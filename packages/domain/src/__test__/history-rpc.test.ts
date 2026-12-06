import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { copyFileSync, linkSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"

import { FileMoveFailed } from "../errors.ts"
import { sha256 } from "../journal.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const TAGS: AudioTags = { title: "Oxbow", artist: "Noor Hask", hasCover: false }
const TONE = new URL("../../../../crates/identity/tests/fixtures/tone.mp3", import.meta.url)
const IN_LIBRARY = "Library/Noor Hask - Oxbow.aiff"

type Options = { readonly title?: string; readonly freq?: number; readonly cover?: number | null }

/** A track in the Inbox. Its cover needs rewriting on approval if it isn't 800 px. */
const arrive = (muse: Harness, path: string, { title = "Oxbow", freq = 440, cover = 800 }: Options = {}) =>
  Effect.gen(function* () {
    if (path.endsWith(".mp3")) copyFileSync(TONE, muse.abs(path))
    else muse.place(path, { freq })
    yield* muse.engine.writeTags(muse.abs(path), { ...TAGS, title })
    if (cover) {
      yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", cover, cover))
    }
    muse.emit(path)
    yield* seen(muse, path)
  })

const seen = (muse: Harness, path: string) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && t.state !== "reading"))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const files = (muse: Harness): string[] =>
  ["Inbox", "Library", "Cold storage"]
    .flatMap((room) =>
      readdirSync(muse.abs(room), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(muse.vault.length + 1)),
    )
    .sort()

const coverOf = (muse: Harness, path: string) =>
  muse.engine.readCover(muse.abs(path)).pipe(Effect.map((cover) => cover && sha256(cover.bytes)))

const undoLast = (muse: Harness) => muse.client.Undo({ entry: null })

const summary = (muse: Harness) =>
  Effect.map(muse.history, (entries) => entries.map(({ action, state, undoable }) => [action, state, undoable]))

describe("undo", () => {
  it.effect("puts an approved track back where it was, under its old name", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/raw name.aiff")
        const before = readFileSync(muse.abs("Inbox/WIP/raw name.aiff"))
        const { entry } = yield* muse.client.Approve({ path: "Inbox/WIP/raw name.aiff" })
        expect(yield* undoLast(muse)).toMatchObject({ id: entry, action: "approve", state: "undone", undoable: false })
        expect(files(muse)).toEqual(["Inbox/WIP/raw name.aiff"])
        expect(readFileSync(muse.abs("Inbox/WIP/raw name.aiff")).equals(before)).toBe(true)
        expect((yield* seen(muse, "Inbox/WIP/raw name.aiff")).lane).toBe("ready")
      }),
    ),
  )

  it.effect("returns an un-processed track to the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Library/Set/by hand.wav", { freq: 300 })
        yield* muse.client.Unprocess({ path: "Library/Set/by hand.wav" })
        expect(files(muse)).toEqual(["Inbox/Other/by hand.wav"])
        yield* undoLast(muse)
        expect(files(muse)).toEqual(["Library/Set/by hand.wav"])
        expect((yield* muse.currentInbox).tracks).toEqual([])
      }),
    ),
  )

  it.effect.each([
    ["brings back the old cover", 640],
    ["takes the cover out when there was none", null],
  ] as const)("of a set cover %s", ([, cover]) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          const path = "Inbox/WIP/tone.mp3"
          yield* arrive(muse, path, { cover })
          const before = yield* coverOf(muse, path)
          const audio = yield* muse.engine.probe(muse.abs(path))
          yield* muse.client.SetCover({ path, image: yield* picture("png", 900, 900) })
          expect(yield* coverOf(muse, path)).not.toBe(before)
          yield* undoLast(muse)
          expect(yield* coverOf(muse, path)).toBe(before)
          const after = yield* muse.engine.probe(muse.abs(path))
          expect(after).toEqual(audio)
          expect(files(muse)).toEqual([path])
          expect((yield* seen(muse, path)).coverSide).toBe(cover)
        }),
      { native: true },
    ),
  )

  it.effect("of an approval also brings back the cover it normalised", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          const path = "Inbox/WIP/tone.mp3"
          yield* arrive(muse, path, { cover: 2000 })
          const before = yield* coverOf(muse, path)
          const { path: to } = yield* muse.client.Approve({ path })
          expect(yield* coverOf(muse, to)).not.toBe(before)
          yield* undoLast(muse)
          expect(yield* coverOf(muse, path)).toBe(before)
          expect(files(muse)).toEqual([path])
        }),
      { native: true },
    ),
  )

  it.effect("walks back through several actions, then says there is nothing left", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff", { title: "A", freq: 300 })
        yield* arrive(muse, "Inbox/WIP/b.aiff", { title: "B", freq: 310 })
        const a = yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.client.Approve({ path: "Inbox/WIP/b.aiff" })
        yield* muse.client.Unprocess({ path: a.path })
        const undone: string[] = []
        for (let n = 0; n < 3; n++) undone.push((yield* undoLast(muse)).from)
        expect(undone).toEqual([a.path, "Inbox/WIP/b.aiff", "Inbox/WIP/a.aiff"])
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff", "Inbox/WIP/b.aiff"])
        expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ _tag: "NotReady", reason: "Nothing to undo." })
      }),
    ),
  )

  it.effect("works after a restart", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.restart
        yield* undoLast(muse)
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff"])
        yield* muse.restart
        expect((yield* Effect.flip(undoLast(muse)))._tag).toBe("NotReady")
        expect(yield* summary(muse)).toEqual([["approve", "undone", false]])
      }),
    ),
  )

  it.effect("a new file under the old Inbox name is left alone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        muse.place("Inbox/WIP/a.aiff", "new")
        yield* undoLast(muse)
        expect(files(muse)).toEqual(["Inbox/WIP/a (2).aiff", "Inbox/WIP/a.aiff"])
        expect(muse.read("Inbox/WIP/a.aiff")).toBe("new")
      }),
    ),
  )

  it.effect("never overwrites a Library file", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Library/x.wav", { freq: 300 })
        yield* muse.client.Unprocess({ path: "Library/x.wav" })
        muse.place("Library/x.wav", "new")
        expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ _tag: "NameTaken", taken: "Library/x.wav" })
        expect(files(muse)).toEqual(["Inbox/Other/x.wav", "Library/x.wav"])
      }),
    ),
  )

  it.effect.each([
    ["is gone", "isn’t where Muse put it", (path: string) => rmSync(path)],
    ["is another recording", "different recording", (path: string) => writeFileSync(path, "x".repeat(400))],
  ] as const)("refuses when the file %s", ([, reason, change]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        change(muse.abs(IN_LIBRARY))
        const left = files(muse)
        const error = yield* Effect.flip(undoLast(muse))
        expect(error).toMatchObject({ _tag: "NotReady", reason: expect.stringContaining(reason) })
        expect(files(muse)).toEqual(left)
      }),
    ),
  )

  it.effect("refuses to replace a cover that was changed since", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const path = "Inbox/WIP/a.aiff"
        yield* arrive(muse, path)
        yield* muse.client.SetCover({ path, image: yield* picture("png", 900, 900) })
        yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", 700, 700))
        const mine = yield* coverOf(muse, path)
        expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ reason: "a.aiff has a different cover now." })
        expect(yield* coverOf(muse, path)).toBe(mine)
      }),
    ),
  )

  it.effect("of a set cover counts when the old cover is already back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const path = "Inbox/WIP/a.aiff"
        yield* arrive(muse, path)
        const old = yield* picture("jpeg", 800, 800)
        yield* muse.client.SetCover({ path, image: yield* picture("png", 900, 900) })
        yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", old)
        yield* undoLast(muse)
        expect(yield* coverOf(muse, path)).toBe(sha256(old))
        expect(yield* summary(muse)).toEqual([["set cover", "undone", false]])
      }),
    ),
  )

  it.effect("can be tried again when the disk refuses", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        muse.onMove((from, to) => Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })))
        expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ _tag: "ChangeFailed", reason: "disk full" })
        expect(files(muse)).toEqual([IN_LIBRARY])
        muse.onMove(() => Effect.void)
        yield* undoLast(muse)
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff"])
      }),
    ),
  )

  it.effect("two at once undo two different actions", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff", { title: "A", freq: 300 })
        yield* arrive(muse, "Inbox/WIP/b.aiff", { title: "B", freq: 310 })
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.client.Approve({ path: "Inbox/WIP/b.aiff" })
        yield* Effect.all([undoLast(muse), undoLast(muse)], { concurrency: "unbounded" })
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff", "Inbox/WIP/b.aiff"])
      }),
    ),
  )

  it.effect("refuses before a vault is open", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ reason: "No vault is open." })
      }),
    ),
  )
})

describe("History", () => {
  it.effect("lists actions newest first, each undoable on its own", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        expect(yield* muse.history).toEqual([])
        yield* arrive(muse, "Inbox/WIP/a.aiff", { title: "A", freq: 300 })
        yield* arrive(muse, "Inbox/WIP/b.aiff", { title: "B", freq: 310 })
        const a = yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.client.Approve({ path: "Inbox/WIP/b.aiff" })
        expect(yield* muse.history).toMatchObject([
          {
            action: "approve",
            from: "Inbox/WIP/b.aiff",
            to: "Library/Noor Hask - B.aiff",
            state: "done",
            undoable: true,
          },
          { id: a.entry, action: "approve", from: "Inbox/WIP/a.aiff", to: a.path, state: "done", undoable: true },
        ])
        yield* muse.client.Undo({ entry: a.entry })
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff", "Library/Noor Hask - B.aiff"])
        expect((yield* muse.history)[1]).toMatchObject({ id: a.entry, state: "undone", undoable: false })
        expect((yield* Effect.flip(muse.client.Undo({ entry: a.entry })))._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect("keeps its order when the clock goes back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff", { title: "A", freq: 300 })
        yield* arrive(muse, "Inbox/WIP/b.aiff", { title: "B", freq: 310 })
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.restart
        yield* TestClock.setTime(0)
        yield* seen(muse, "Inbox/WIP/b.aiff")
        yield* TestClock.setTime(0)
        yield* muse.client.Approve({ path: "Inbox/WIP/b.aiff" })
        expect((yield* undoLast(muse)).from).toBe("Inbox/WIP/b.aiff")
      }),
    ),
  )

  it.effect("a file that has moved on is put back by undoing the later move first", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        const approved = yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.client.Unprocess({ path: approved.path })
        expect(yield* summary(muse)).toEqual([
          ["unprocess", "done", true],
          ["approve", "done", false],
        ])
        yield* undoLast(muse)
        expect(yield* summary(muse)).toEqual([
          ["unprocess", "undone", false],
          ["approve", "done", true],
        ])
      }),
    ),
  )

  it.effect("a cover set in the Inbox can be undone after the track is approved", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const path = "Inbox/WIP/a.aiff"
        yield* arrive(muse, path)
        const before = yield* coverOf(muse, path)
        yield* muse.client.SetCover({ path, image: yield* picture("png", 900, 900) })
        yield* seen(muse, path)
        yield* muse.client.Approve({ path })
        const setCover = (yield* muse.history)[1]!
        yield* muse.client.Undo({ entry: setCover.id })
        expect(files(muse)).toEqual([IN_LIBRARY])
        expect(yield* coverOf(muse, IN_LIBRARY)).toBe(before)
      }),
    ),
  )

  it.effect("shows what the disk refused, and why", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        muse.onMove((from, to) => Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })))
        yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/a.aiff" }))
        expect(yield* muse.history).toMatchObject([{ state: "failed", reason: "disk full", undoable: false }])
      }),
    ),
  )

  it.effect("an approval that only got as far as the cover is shown as that, and undone as that", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          const path = "Inbox/WIP/tone.mp3"
          yield* arrive(muse, path, { cover: 2000 })
          const before = yield* coverOf(muse, path)
          muse.onMove((from, to) =>
            to.includes("Library") ? Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })) : Effect.void,
          )
          yield* Effect.flip(muse.client.Approve({ path }))
          expect(yield* muse.history).toMatchObject([{ action: "set cover", to: path, state: "done", undoable: true }])
          yield* undoLast(muse)
          expect(yield* coverOf(muse, path)).toBe(before)
        }),
      { native: true },
    ),
  )

  it.effect("opening another vault shows that vault’s actions", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        muse.place("other/x.txt", "x")
        yield* muse.client.OpenVault({ path: muse.abs("other") })
        yield* muse.breathe(20)
        expect(yield* muse.history).toEqual([])
        expect((yield* Effect.flip(undoLast(muse)))._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect.each([
    ["not YAML", "{{{"],
    ["not an entry", "hello: there"],
    ["a path outside the vault", (yaml: string) => yaml.replaceAll("Inbox/WIP", "Inbox/../..")],
    ["a path outside the rooms", (yaml: string) => yaml.replaceAll("Inbox/WIP", ".muse")],
    ["another entry’s id", (yaml: string) => yaml.replace(/^id: .*/m, "id: x")],
  ] as const)("skips a Journal file that is %s", ([, contents]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        const [name] = muse.list(".muse/journal")
        const file = muse.abs(`.muse/journal/${name}`)
        writeFileSync(file, typeof contents === "string" ? contents : contents(readFileSync(file, "utf8")))
        yield* muse.restart
        expect(yield* muse.history).toEqual([])
        expect((yield* Effect.flip(undoLast(muse)))._tag).toBe("NotReady")
        expect(files(muse)).toEqual([IN_LIBRARY])
      }),
    ),
  )
})

describe("after a crash", () => {
  it.effect("between the Journal write and the move, the track is back in the Inbox and Ready", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(muse.client.Approve({ path: "Inbox/WIP/a.aiff" }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        yield* muse.breathe(50)
        expect(muse.list(".muse/journal")).toHaveLength(1)
        yield* muse.recover
        expect((yield* seen(muse, "Inbox/WIP/a.aiff")).lane).toBe("ready")
        expect(yield* muse.history).toMatchObject([
          { state: "failed", reason: "Muse quit before this finished.", undoable: false },
        ])
        yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        expect(files(muse)).toEqual([IN_LIBRARY])
      }),
    ),
  )

  it.effect("between the move and the Journal’s last write, the approval counts and can be undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        muse.crashAfterWrites(2)
        yield* Effect.forkDetach(muse.client.Approve({ path: "Inbox/WIP/a.aiff" }))
        while (!muse.hasCrashed() || !muse.exists(IN_LIBRARY)) yield* muse.breathe()
        yield* muse.recover
        expect(yield* summary(muse)).toEqual([["approve", "done", true]])
        yield* undoLast(muse)
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff"])
      }),
    ),
  )

  it.effect("halfway through a move, the file ends up with one name", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(muse.client.Approve({ path: "Inbox/WIP/a.aiff" }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        linkSync(muse.abs("Inbox/WIP/a.aiff"), muse.abs(IN_LIBRARY))
        yield* muse.recover
        expect(files(muse)).toEqual([IN_LIBRARY])
        expect(yield* summary(muse)).toEqual([["approve", "done", true]])
        yield* muse.pass(3_000)
        expect((yield* muse.currentInbox).tracks).toEqual([])
      }),
    ),
  )

  it.effect("the app crashing again during recovery is fine", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.aiff")
        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(muse.client.Approve({ path: "Inbox/WIP/a.aiff" }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        const [name] = muse.list(".muse/journal")
        const started = muse.read(`.muse/journal/${name}`)
        yield* muse.recover
        writeFileSync(muse.abs(`.muse/journal/${name}`), started)
        yield* muse.recover
        expect(yield* summary(muse)).toEqual([["approve", "failed", false]])
        expect(files(muse)).toEqual(["Inbox/WIP/a.aiff"])
      }),
    ),
  )

  type Change = (muse: Harness) => Effect.Effect<unknown, unknown>
  const path = "Inbox/Other/tone.wav"
  const approve: Change = (muse) => muse.client.Approve({ path })
  const setCover: Change = (muse) =>
    Effect.flatMap(picture("png", 900, 900), (image) => muse.client.SetCover({ path, image }))
  const undo: Change = undoLast

  // Every write the change makes is a place the app could die.
  it.effect.each([
    ["approving", [], approve, 7],
    ["setting a cover", [], setCover, 7],
    ["undoing an approval", [approve], undo, 8],
    ["undoing a set cover", [setCover], undo, 7],
  ] as const)(
    "at any point while %s, nothing is lost and it can be done again",
    ([, setup, change, writesMade]) =>
      Effect.gen(function* () {
        let crashes = 0
        for (let writes = 0; ; writes++) {
          const finished = yield* withHarness(
            (muse) =>
              Effect.gen(function* () {
                yield* muse.open
                yield* arrive(muse, path, { cover: 2000 })
                const original = yield* coverOf(muse, path)
                const audio = (yield* muse.engine.probe(muse.abs(path))).pcmSha256
                for (const step of setup) {
                  yield* step(muse)
                  yield* muse.breathe()
                }
                muse.crashAfterWrites(writes)
                let finished = false
                yield* change(muse).pipe(
                  Effect.tap(() => Effect.sync(() => (finished = true))),
                  Effect.forkDetach,
                )
                while (!finished && !muse.hasCrashed()) yield* muse.breathe(5)
                yield* muse.recover

                // One file, whole, with one of the covers it should have, and nothing half-made.
                const [file, ...others] = files(muse)
                expect(others, `after ${writes} writes`).toEqual([])
                const probe = yield* muse.engine.probe(muse.abs(file!))
                expect(probe.pcmSha256).toBe(audio)
                expect(probe.tags).toMatchObject({ title: "Oxbow", artist: "Noor Hask", hasCover: true })
                if (file === path) yield* seen(muse, path)

                // Undoing whatever is left to undo always returns to the start.
                while ((yield* muse.history).some((entry) => entry.undoable)) yield* undoLast(muse)
                expect(files(muse), `undone after ${writes} writes`).toEqual([path])
                expect(yield* coverOf(muse, path), `cover after ${writes} writes`).toBe(original)
                expect(muse.works().join(), `whose cover after ${writes} writes`).not.toContain("ownCovers")
                return finished
              }),
            { native: true },
          )
          if (finished) break
          crashes += 1
        }
        expect(crashes).toBe(writesMade)
      }),
    60_000,
  )
})

describe("audio is never permanently deleted", () => {
  it.effect("whatever is done, every recording is still in the vault", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const inbox = ["a", "b", "c"].map((name) => `Inbox/WIP/${name}.aiff`)
        for (const [n, path] of inbox.entries()) {
          yield* arrive(muse, path, {
            title: n === 0 ? "A" : "Same name",
            freq: 300 + 40 * n,
            cover: n === 2 ? 2000 : 800,
          })
        }
        const recordings = () =>
          files(muse)
            .map((path) => sha256(readFileSync(muse.abs(path))))
            .sort()
        const before = recordings()
        // A repeatable shuffle of every command, valid and not.
        let seed = 7
        const pick = (below: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 65536) % below
        for (let turn = 0; turn < 60; turn++) {
          const there = files(muse)
          const path = there[pick(there.length)]!
          const entries = yield* muse.history
          const entry = entries[pick(Math.max(1, entries.length))]?.id ?? null
          const image = yield* picture("jpeg", 600 + turn, 600 + turn)
          const commands: readonly Effect.Effect<unknown, unknown>[] = [
            muse.client.Approve({ path }),
            muse.client.Unprocess({ path }),
            muse.client.SetCover({ path, image }),
            undoLast(muse),
            muse.client.Undo({ entry }),
            Effect.sync(() => renameSync(muse.abs(path), muse.abs(`Library/${turn} ${basename(path)}`))),
          ]
          yield* Effect.ignore(commands[pick(commands.length)]!)
          expect(recordings(), `turn ${turn}`).toEqual(before)
        }
      }),
    ),
  )
})
