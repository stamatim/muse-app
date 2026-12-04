import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { readFileSync, writeFileSync } from "node:fs"

import { type Harness, withHarness } from "./harness.ts"

const BROKEN = "Inbox/WIP/broken.wav"

const arriveBroken = (muse: Harness, path = BROKEN) =>
  Effect.gen(function* () {
    muse.place(path, "not audio")
    muse.emit(path)
    yield* muse.inboxWhen((s) => s.tracks.some((t) => t.path === path && t.state === "unplayable"))
  })

const arrivePlayable = (muse: Harness, path: string, freq = 440) =>
  Effect.gen(function* () {
    muse.place(path, { freq })
    muse.emit(path)
    yield* muse.inboxWhen((s) => s.tracks.some((t) => t.path === path && t.state === "read"))
  })

const audioOf = (muse: Harness, path: string, client = muse.client) =>
  client.ReadAudio({ path }).pipe(
    Stream.runCollect,
    Effect.map((chunks) => Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))),
  )

describe("Unplayable files (#71)", () => {
  it.effect("an Unplayable file goes to the OS Trash, never a permanent delete", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        const { entry } = yield* muse.client.TrashUnplayable({ path: BROKEN })
        expect(entry).toBeTruthy()
        expect(muse.exists(BROKEN)).toBe(false)
        expect(muse.trashed()).toEqual(["broken.wav"])
        expect(readFileSync(muse.trashedPath("broken.wav"), "utf8")).toBe("not audio")
        yield* muse.inboxWhen((s) => !s.tracks.some((t) => t.path === BROKEN))
      }),
    ),
  )

  it.effect("History shows it, and Muse can't undo it: the Trash can", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        const { entry } = yield* muse.client.TrashUnplayable({ path: BROKEN })
        const [shown] = yield* muse.history
        expect(shown).toMatchObject({ id: entry, action: "trash", from: BROKEN, state: "done", undoable: false })
        expect((yield* Effect.flip(muse.client.Undo({ entry })))._tag).toBe("NotReady")
        expect(muse.exists(BROKEN)).toBe(false)
      }),
    ),
  )

  it.effect("only a file that won't decode, and only in the Inbox", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrivePlayable(muse, "Inbox/WIP/good.wav")
        muse.place("Library/broken.wav", "not audio")
        for (const path of ["Inbox/WIP/good.wav", "Inbox/WIP/gone.wav", "Library/broken.wav", "../x.wav"]) {
          expect((yield* Effect.flip(muse.client.TrashUnplayable({ path })))._tag).toBe("NotReady")
        }
        expect(muse.exists("Inbox/WIP/good.wav")).toBe(true)
        expect(muse.exists("Library/broken.wav")).toBe(true)
        expect(muse.trashed()).toEqual([])
      }),
    ),
  )

  it.effect("a file that changed since it was shown stays", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        // Syncthing brings a good copy before the Inbox has heard about it.
        muse.place(BROKEN, { freq: 330 })
        expect((yield* Effect.flip(muse.client.TrashUnplayable({ path: BROKEN })))._tag).toBe("NotReady")
        expect(muse.exists(BROKEN)).toBe(true)
        expect(muse.trashed()).toEqual([])
      }),
    ),
  )

  it.effect("a crash after the file went to the Trash is settled as done on the next start", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        // The Journal's plan is written, then the app dies writing how it ended.
        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(muse.client.TrashUnplayable({ path: BROKEN }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        expect(muse.trashed()).toEqual(["broken.wav"])
        yield* muse.recover
        expect(yield* muse.history).toMatchObject([{ action: "trash", from: BROKEN, state: "done", undoable: false }])
      }),
    ),
  )

  it.effect("a crash before the Journal is written leaves the file where it was", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        muse.crashAfterWrites(0)
        yield* Effect.forkDetach(muse.client.TrashUnplayable({ path: BROKEN }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        yield* muse.breathe(50)
        yield* muse.recover
        expect(muse.exists(BROKEN)).toBe(true)
        expect(muse.trashed()).toEqual([])
        yield* muse.inboxWhen((s) => s.tracks.some((t) => t.path === BROKEN && t.state === "unplayable"))
      }),
    ),
  )

  it.effect("only the Writer may", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arriveBroken(muse)
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        expect((yield* Effect.flip(other.client.TrashUnplayable({ path: BROKEN })))._tag).toBe("NotWriter")
        expect(muse.exists(BROKEN)).toBe(true)
      }),
    ),
  )
})

describe("Quick preview (#71)", () => {
  it.effect("sends the file's bytes, in pieces", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const path = "Inbox/Beatport/long.wav"
        muse.place(path, "")
        // Bigger than one piece.
        const bytes = Buffer.alloc(3_500_000, 7)
        writeFileSync(muse.abs(path), bytes)
        const chunks = yield* muse.client.ReadAudio({ path }).pipe(Stream.runCollect)
        expect(chunks.length).toBeGreaterThan(1)
        expect(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).equals(bytes)).toBe(true)
      }),
    ),
  )

  it.effect("plays from the Library and Cold storage too, and on a Mac that isn't the Writer", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Library/a.wav", { freq: 440 })
        muse.place("Cold storage/Duplicates/b.wav", { freq: 550 })
        expect((yield* audioOf(muse, "Library/a.wav")).equals(readFileSync(muse.abs("Library/a.wav")))).toBe(true)
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        const cold = yield* audioOf(muse, "Cold storage/Duplicates/b.wav", other.client)
        expect(cold.equals(readFileSync(muse.abs("Cold storage/Duplicates/b.wav")))).toBe(true)
      }),
    ),
  )

  it.effect("refuses anything that isn't an audio file in a room", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect((yield* Effect.flip(audioOf(muse, "Inbox/WIP/a.wav")))._tag).toBe("NotReady")
        yield* muse.open
        muse.place(".muse/settings.yaml", "secret: no")
        muse.place("Inbox/WIP/notes.txt", "hello")
        for (const path of [
          ".muse/settings.yaml",
          "Inbox/WIP/notes.txt",
          "Inbox/WIP/gone.wav",
          "Inbox/../../outside.wav",
          "/etc/hosts",
        ]) {
          expect((yield* Effect.flip(audioOf(muse, path)))._tag).toBe("NotReady")
        }
      }),
    ),
  )
})
