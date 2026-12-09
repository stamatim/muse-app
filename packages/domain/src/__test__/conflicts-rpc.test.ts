/** Sync conflict cards (#69). */
import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { readFileSync, writeFileSync } from "node:fs"
import type { SyncConflict } from "@muse/contract"

import { sha256 } from "../journal.ts"
import { type Harness, withHarness } from "./harness.ts"
import { files, filesBecome, libraryRead, put, seen, staysSo } from "./keepers.ts"

const STAMP = ".sync-conflict-20261209-101500-ABCDEFG"

/** Where Syncthing puts the other machine's version of a file. */
const conflictOf = (path: string) => path.replace(/(\.[^.]+)$/, `${STAMP}$1`)

const IN_INBOX = "Inbox/WIP/oxbow.wav"
const IN_LIBRARY = "Library/Noor Hask - Oxbow.wav"
const ASIDE = "Cold storage/Conflicts"

const bytes = (muse: Harness, path: string) => sha256(readFileSync(muse.abs(path)))

/**
 * The same audio, tagged differently on another machine. Real tags live in the file, so its bytes differ too; the
 * fake keeps its samples, so it is still the same recording.
 */
const putCopy = (muse: Harness, original: string, title = "Oxbow (Extended Mix)") =>
  Effect.sync(() => {
    const copy = writeCopy(muse, original)
    muse.identity.tagFile(muse.abs(copy), { title, artist: "Noor Hask", label: "Hask Records", hasCover: false })
    muse.emit(copy)
    return copy
  })

/** Another file of the same samples, as the fake reads it. */
const writeCopy = (muse: Harness, original: string, byte = 30) => {
  const copy = conflictOf(original)
  const data = readFileSync(muse.abs(original))
  data[byte] = data[byte]! ^ 1
  writeFileSync(muse.abs(copy), data)
  return copy
}

const cardFor = (muse: Harness, copy: string, check: (conflict: SyncConflict) => boolean = () => true) =>
  muse
    .inboxWhen((s) => s.conflicts.some((c) => c.path === copy && check(c)))
    .pipe(Effect.map((s) => s.conflicts.find((c) => c.path === copy)!))

const noCards = (muse: Harness) => muse.inboxWhen((s) => s.conflicts.length === 0)

/** A Library file, and its conflict copy. */
const inLibrary = (muse: Harness) =>
  Effect.gen(function* () {
    yield* put(muse, IN_LIBRARY)
    yield* muse.open
    yield* libraryRead(muse)
    const copy = yield* putCopy(muse, IN_LIBRARY)
    return { copy, card: yield* cardFor(muse, copy) }
  })

/** An Inbox file, and its conflict copy. */
const inInbox = (muse: Harness) =>
  Effect.gen(function* () {
    yield* muse.open
    yield* put(muse, IN_INBOX)
    yield* seen(muse, IN_INBOX, (t) => t.lane === "ready")
    const copy = yield* putCopy(muse, IN_INBOX)
    return { copy, card: yield* cardFor(muse, copy) }
  })

const titleOf = (muse: Harness, path: string) => Effect.map(muse.engine.readTags(muse.abs(path)), (t) => t.title)

describe("a Sync conflict card", () => {
  it.effect("shows a conflict copy of an Inbox file on its original, which never becomes an arrival", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inInbox(muse)
        expect(card).toMatchObject({
          path: copy,
          original: IN_INBOX,
          device: "ABCDEFG",
          savedAt: "2026-12-09 10:15:00",
          isSameAudio: true,
          differing: [
            { field: "title", original: "Oxbow", copy: "Oxbow (Extended Mix)" },
            { field: "label", original: null, copy: "Hask Records" },
          ],
        })
        const state = yield* muse.inboxWhen((s) => s.tracks.some((t) => t.conflict !== null))
        expect(state.tracks.map((t) => t.path)).toEqual([IN_INBOX])
        expect(state.tracks[0]).toMatchObject({ lane: "attention", conflict: card })
      }),
    ),
  )

  it.effect("shows a conflict copy of a Library file, which stays out of the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        expect(card).toMatchObject({ path: copy, original: IN_LIBRARY, isSameAudio: true })
        expect((yield* muse.library).map((t) => t.path)).toEqual([IN_LIBRARY])
        expect((yield* muse.currentInbox).tracks).toEqual([])
      }),
    ),
  )

  it.effect("says when the copy is other audio", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, IN_LIBRARY)
        yield* muse.open
        yield* libraryRead(muse)
        const copy = conflictOf(IN_LIBRARY)
        yield* put(muse, copy, { freq: 330, title: "Oxbow" })
        const card = yield* cardFor(muse, copy)
        expect(card).toMatchObject({ isSameAudio: false, differing: [] })
      }),
    ),
  )

  it.effect("waits for the original, and is gone with the copy", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy } = yield* inLibrary(muse)
        muse.remove(copy)
        yield* noCards(muse)
      }),
    ),
  )
})

describe("keeping one version", () => {
  it.effect("keeping the original sends the copy to Cold storage, for a conflict", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        const copied = bytes(muse, copy)
        const moved = yield* muse.client.ResolveConflict({ path: copy, keep: "original", conflict: card })
        expect(moved.path).toBe(IN_LIBRARY)
        expect(files(muse)).toEqual([`${ASIDE}/Noor Hask - Oxbow.wav`, IN_LIBRARY].sort())
        expect(bytes(muse, `${ASIDE}/Noor Hask - Oxbow.wav`)).toBe(copied)
        yield* noCards(muse)
        const cold = yield* muse.coldStorage
        expect(cold).toMatchObject([{ path: `${ASIDE}/Noor Hask - Oxbow.wav`, reason: "conflict" }])
      }),
    ),
  )

  it.effect("keeping the copy puts it in the original's place, and the original in Cold storage", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        const [original, copied] = [bytes(muse, IN_LIBRARY), bytes(muse, copy)]
        const moved = yield* muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card })
        expect(moved.path).toBe(IN_LIBRARY)
        expect(files(muse)).toEqual([`${ASIDE}/Noor Hask - Oxbow.wav`, IN_LIBRARY].sort())
        expect(bytes(muse, IN_LIBRARY)).toBe(copied)
        expect(bytes(muse, `${ASIDE}/Noor Hask - Oxbow.wav`)).toBe(original)
        expect(yield* titleOf(muse, IN_LIBRARY)).toBe("Oxbow (Extended Mix)")
        yield* noCards(muse)
      }),
    ),
  )

  it.effect("keeping the copy of an Inbox file shows it in the Inbox with its own tags", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inInbox(muse)
        yield* muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card })
        const track = yield* seen(muse, IN_INBOX, (t) => t.tags.title === "Oxbow (Extended Mix)")
        expect(track).toMatchObject({ conflict: null, lane: "ready" })
        expect(files(muse)).toEqual([`${ASIDE}/oxbow.wav`, IN_INBOX].sort())
      }),
    ),
  )

  it.effect("is journaled, and undone with ⌘Z", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        const [original, copied] = [bytes(muse, IN_LIBRARY), bytes(muse, copy)]
        const { entry } = yield* muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card })
        expect((yield* muse.history)[0]).toMatchObject({
          id: entry,
          action: "conflict",
          from: copy,
          to: IN_LIBRARY,
          replaced: IN_LIBRARY,
          undoable: true,
        })
        yield* muse.client.Undo({ entry: null })
        expect(files(muse)).toEqual([IN_LIBRARY, copy].sort())
        expect(bytes(muse, IN_LIBRARY)).toBe(original)
        expect(bytes(muse, copy)).toBe(copied)
        const back = yield* cardFor(muse, copy)
        expect(back.differing).toEqual(card.differing)
        yield* staysSo(muse, [IN_LIBRARY, copy])
      }),
    ),
  )

  it.effect("is undone with ⌘Z even when rekordbox has the file, as its path doesn't change", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([IN_LIBRARY])
        const { copy, card } = yield* inLibrary(muse)
        yield* muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card })
        yield* muse.client.Undo({ entry: null })
        expect(files(muse)).toEqual([IN_LIBRARY, copy].sort())
      }),
    ),
  )

  it.effect("keeping the original is undone too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inInbox(muse)
        const { entry } = yield* muse.client.ResolveConflict({ path: copy, keep: "original", conflict: card })
        yield* muse.client.Undo({ entry })
        expect(files(muse)).toEqual([IN_INBOX, copy].sort())
        yield* cardFor(muse, copy)
        yield* seen(muse, IN_INBOX, (t) => t.conflict !== null && t.lane === "attention")
      }),
    ),
  )

  it.effect("is refused when either version changed since the card was shown", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        // Syncthing brings a newer copy before the card has heard of it.
        writeFileSync(muse.abs(copy), Buffer.concat([readFileSync(muse.abs(copy)), Buffer.alloc(2)]))
        muse.identity.tagFile(muse.abs(copy), { title: "Oxbow (Dub)", artist: "Noor Hask", hasCover: false })
        const error = yield* Effect.flip(muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card }))
        expect(error._tag).toBe("NotReady")
        expect(files(muse)).toEqual([IN_LIBRARY, copy].sort())
        muse.emit(copy)
        yield* cardFor(muse, copy, (c) => c.differing.some((d) => d.copy === "Oxbow (Dub)"))
      }),
    ),
  )

  it.effect("only the Writer may", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inLibrary(muse)
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        const error = yield* Effect.flip(other.client.ResolveConflict({ path: copy, keep: "copy", conflict: card }))
        expect(error._tag).toBe("NotWriter")
        expect(files(muse)).toEqual([IN_LIBRARY, copy].sort())
      }),
    ),
  )

  it.effect(
    "a crash at any write leaves both versions, finished or as they were",
    () =>
      Effect.gen(function* () {
        let crashes = 0
        for (let writes = 0; writes < 20; writes++) {
          const finished = yield* withHarness((muse) =>
            Effect.gen(function* () {
              const { copy, card } = yield* inLibrary(muse)
              const [original, copied] = [bytes(muse, IN_LIBRARY), bytes(muse, copy)]
              muse.crashAfterWrites(writes)
              let finished = false
              yield* muse.client.ResolveConflict({ path: copy, keep: "copy", conflict: card }).pipe(
                Effect.tap(() => Effect.sync(() => (finished = true))),
                Effect.forkDetach,
              )
              while (!finished && !muse.hasCrashed()) yield* muse.breathe(5)
              yield* muse.breathe(30)
              yield* muse.recover
              yield* muse.breathe(30)
              const aside = `${ASIDE}/Noor Hask - Oxbow.wav`
              const isDone = JSON.stringify(files(muse)) === JSON.stringify([aside, IN_LIBRARY].sort())
              if (isDone) {
                expect([bytes(muse, IN_LIBRARY), bytes(muse, aside)]).toEqual([copied, original])
              } else {
                expect(files(muse), `after ${writes} writes`).toEqual([IN_LIBRARY, copy].sort())
                expect([bytes(muse, IN_LIBRARY), bytes(muse, copy)]).toEqual([original, copied])
              }
              return finished
            }),
          )
          if (finished) break
          crashes += 1
        }
        expect(crashes).toBeGreaterThanOrEqual(2)
      }),
    120_000,
  )
})

describe("an original with a Sync conflict", () => {
  it.effect("isn't approved until one version is kept", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy, card } = yield* inInbox(muse)
        const error = yield* Effect.flip(muse.client.Approve({ path: IN_INBOX }))
        expect(error._tag).toBe("NotReady")
        const all = yield* muse.client.ApproveAll({ paths: [IN_INBOX] })
        expect(all.approved).toEqual([])
        expect(files(muse)).toEqual([IN_INBOX, copy].sort())
        yield* muse.client.ResolveConflict({ path: copy, keep: "original", conflict: card })
        yield* seen(muse, IN_INBOX, (t) => t.lane === "ready")
        yield* muse.client.Approve({ path: IN_INBOX })
      }),
    ),
  )

  it.effect("isn't un-processed", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy } = yield* inLibrary(muse)
        expect((yield* Effect.flip(muse.client.Unprocess({ path: IN_LIBRARY })))._tag).toBe("NotReady")
        expect(files(muse)).toEqual([IN_LIBRARY, copy].sort())
      }),
    ),
  )

  it.effect("isn't moved aside as a duplicate, nor is a Keeper with one replaced", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        // The same recording in the Library, as an MP3, and in the Inbox, as a WAV that would replace it.
        yield* put(muse, "Library/Noor Hask - Oxbow.mp3")
        const keeperCopy = yield* putCopy(muse, "Library/Noor Hask - Oxbow.mp3")
        yield* put(muse, "Inbox/WIP/same.mp3")
        const sameCopy = yield* putCopy(muse, "Inbox/WIP/same.mp3")
        yield* put(muse, IN_INBOX)
        yield* muse.open
        yield* cardFor(muse, sameCopy)
        yield* cardFor(muse, keeperCopy)
        yield* staysSo(muse, ["Library/Noor Hask - Oxbow.mp3", keeperCopy, "Inbox/WIP/same.mp3", sameCopy, IN_INBOX])
      }),
    ),
  )
})

describe("conflict copies", () => {
  it.effect("that were there before Muse started are found", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, IN_LIBRARY)
        const copy = writeCopy(muse, IN_LIBRARY)
        yield* muse.open
        yield* cardFor(muse, copy)
        yield* filesBecome(muse, [IN_LIBRARY, copy])
      }),
    ),
  )

  it.effect("are shown on a Mac that isn't the Writer", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { copy } = yield* inLibrary(muse)
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        for (let turn = 0; turn < 150; turn++) {
          const [state] = yield* other.client.WatchInbox().pipe(Stream.take(1), Stream.runCollect)
          if (state?.conflicts.some((c) => c.path === copy)) return
          yield* muse.pass(500)
        }
        throw new Error("The reader never showed the card")
      }),
    ),
  )
})
