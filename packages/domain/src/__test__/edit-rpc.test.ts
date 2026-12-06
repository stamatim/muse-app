import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import type { InboxState, TagEdits } from "@muse/contract"

import { FileMoveFailed } from "../errors.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { files, KEEPER, put, until, withKeeper } from "./keepers.ts"
import { picture } from "./pictures.ts"

const TONE = new URL("../../../../crates/identity/tests/fixtures/tone.mp3", import.meta.url)
const PATH = "Inbox/WIP/tone.mp3"
const TAGS: AudioTags = { title: "Oxbow", artist: "Noor Hask", album: "Demos", hasCover: false }

/** The real native module keeps tags in each file, so most of these use it. */
const native = { native: true }

type Track = InboxState["tracks"][number]

const trackWhen = (muse: Harness, path: string, check: (track: Track) => boolean) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const arrive = (muse: Harness, path = PATH, tags: Partial<AudioTags> = {}, cover = 800) =>
  Effect.gen(function* () {
    copyFileSync(TONE, muse.abs(path))
    yield* muse.engine.writeTags(muse.abs(path), { ...TAGS, ...tags })
    if (cover) yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", cover, cover))
    muse.emit(path)
    return yield* trackWhen(muse, path, (t) => t.state !== "reading")
  })

const now = (muse: Harness, path = PATH) =>
  Effect.map(muse.currentInbox, (s) => s.tracks.find((track) => track.path === path)!)

const inFile = (muse: Harness, path = PATH) => muse.engine.readTags(muse.abs(path))

const edit = (muse: Harness, edits: TagEdits, path = PATH) => muse.client.EditTags({ path, edits })

const undoLast = (muse: Harness) => muse.client.Undo({ entry: null })

const setTags = (muse: Harness, path: string, tags: Partial<AudioTags>) =>
  Effect.gen(function* () {
    yield* muse.engine.writeTags(muse.abs(path), { ...(yield* muse.engine.readTags(muse.abs(path))), ...tags })
    muse.emit(path)
  })

describe("editing tags", () => {
  it.effect("writes the file, shows You, and leaves everything else alone", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const before = yield* muse.engine.probe(muse.abs(PATH))
          yield* edit(muse, { title: " Night Ferry ", label: "Undertow" })
          expect(yield* inFile(muse)).toEqual({ ...before.tags, title: "Night Ferry", label: "Undertow" })
          expect((yield* muse.engine.probe(muse.abs(PATH))).pcmSha256).toBe(before.pcmSha256)
          expect(yield* now(muse)).toMatchObject({
            tags: { title: "Night Ferry", artist: "Noor Hask", label: "Undertow" },
            origins: { title: "You", artist: "File", label: "You", isrc: null },
            targetName: "Noor Hask - Night Ferry.mp3",
          })
          expect(readdirSync(muse.abs("Inbox/WIP"))).toEqual(["tone.mp3"])
        }),
      native,
    ),
  )

  it.effect("what was missing makes the track Ready at once", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          expect((yield* arrive(muse, PATH, { artist: null })).lane).toBe("attention")
          yield* edit(muse, { artist: "Saule" })
          expect(yield* now(muse)).toMatchObject({ lane: "ready", missing: [] })
          const { path } = yield* muse.client.Approve({ path: PATH })
          expect(path).toBe("Library/Saule - Oxbow.mp3")
        }),
      native,
    ),
  )

  it.effect("clearing a Required field needs you again", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { title: "", album: null })
          expect(yield* now(muse)).toMatchObject({
            lane: "attention",
            missing: [{ field: "Title", reason: "missing" }],
            tags: { title: null, album: null },
            origins: { title: "You", album: "You" },
          })
          expect(yield* inFile(muse)).toMatchObject({ title: undefined, album: undefined })
        }),
      native,
    ),
  )

  it.effect("nothing different is no edit", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          expect(yield* edit(muse, { title: " Oxbow ", label: "  " })).toBeNull()
          expect(yield* edit(muse, {})).toBeNull()
          expect((yield* now(muse)).origins.title).toBe("File")
          expect(yield* muse.history).toEqual([])
        }),
      native,
    ),
  )

  it.effect.each([
    [{ date: "May 2024" }, "not a date"],
    [{ title: "Fine", label: "x".repeat(501) }, "too long"],
  ] as const)("refuses %j whole", ([edits, reason]) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const before = readFileSync(muse.abs(PATH))
          expect(yield* Effect.flip(edit(muse, edits))).toMatchObject({ _tag: "EditRejected", reason })
          expect(readFileSync(muse.abs(PATH)).equals(before)).toBe(true)
          expect((yield* now(muse)).origins.title).toBe("File")
        }),
      native,
    ),
  )

  it.effect("refuses a file that is gone, unplayable or not in the Inbox", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect((yield* Effect.flip(edit(muse, { title: "X" })))._tag).toBe("NotReady")
        yield* muse.open
        muse.place("Inbox/WIP/bad.aiff", "not audio")
        muse.emit("Inbox/WIP/bad.aiff")
        yield* trackWhen(muse, "Inbox/WIP/bad.aiff", (t) => t.state === "unplayable")
        for (const path of ["Inbox/WIP/bad.aiff", "Inbox/WIP/gone.aiff", "Library/x.wav", "../x.wav"]) {
          expect((yield* Effect.flip(edit(muse, { title: "X" }, path)))._tag).toBe("NotReady")
        }
        expect(muse.works().join()).not.toContain("edits")
      }),
    ),
  )

  it.effect("only the Writer may", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        const error = yield* Effect.flip(other.client.EditTags({ path: PATH, edits: { title: "X" } }))
        expect(error._tag).toBe("NotWriter")
        const all = yield* Effect.flip(other.client.ApproveAll({ paths: [PATH] }))
        expect(all._tag).toBe("NotWriter")
      }),
    ),
  )

  it.effect("a file the disk won’t replace stays as it was, and so does its Origin", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { album: "Mine" })
          const before = readFileSync(muse.abs(PATH))
          muse.onMove((from, to) => Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })))
          const error = yield* Effect.flip(edit(muse, { title: "X", album: "Y" }))
          expect(error).toMatchObject({ _tag: "ChangeFailed", reason: "disk full" })
          expect(readFileSync(muse.abs(PATH)).equals(before)).toBe(true)
          expect(readdirSync(muse.abs("Inbox/WIP"))).toEqual(["tone.mp3"])
          yield* muse.restart
          expect(yield* trackWhen(muse, PATH, (t) => t.state === "read")).toMatchObject({
            tags: { title: "Oxbow", album: "Mine" },
            origins: { title: "File", album: "You" },
          })
        }),
      native,
    ),
  )

  it.effect("a write that damages the audio never reaches the file", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/WIP/a.aiff")
        yield* trackWhen(muse, "Inbox/WIP/a.aiff", (t) => t.state === "read")
        const before = readFileSync(muse.abs("Inbox/WIP/a.aiff"))
        muse.damageAudio()
        const error = yield* Effect.flip(edit(muse, { title: "X" }, "Inbox/WIP/a.aiff"))
        expect(error).toMatchObject({ _tag: "ChangeFailed", reason: expect.stringContaining("changed the audio") })
        expect(readFileSync(muse.abs("Inbox/WIP/a.aiff")).equals(before)).toBe(true)
      }),
    ),
  )
})

describe("an edit", () => {
  it.effect("outlives a restart and a lost cache", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { title: "Night Ferry", label: null, album: null })
          yield* muse.stop
          for (const name of readdirSync(muse.abs(".muse"))) {
            if (name.includes("sqlite") || name.includes("cache"))
              rmSync(muse.abs(`.muse/${name}`), { recursive: true })
          }
          yield* muse.restart
          const track = yield* trackWhen(muse, PATH, (t) => t.state === "read")
          expect(track.tags.title).toBe("Night Ferry")
          expect(track.origins).toMatchObject({ title: "You", album: "You", label: null, artist: "File" })
        }),
      native,
    ),
  )

  it.effect("wins over tags that Enrichment or anything else writes later, and goes into the Library", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { title: "Night Ferry", album: null })
          for (const label of ["Undertow", "Overtow"]) {
            yield* setTags(muse, PATH, { title: "Wrong", album: "Wrong", label })
            expect(yield* trackWhen(muse, PATH, (t) => t.tags.label === label)).toMatchObject({
              tags: { title: "Night Ferry", album: null },
              origins: { title: "You", album: "You", label: "File" },
            })
          }
          const { path } = yield* muse.client.Approve({ path: PATH })
          expect(path).toBe("Library/Noor Hask - Night Ferry.mp3")
          expect(yield* inFile(muse, path)).toMatchObject({ title: "Night Ferry", album: undefined, label: "Overtow" })

          // Undo puts back what the file said, but the edit is still the user's.
          yield* undoLast(muse)
          expect(yield* inFile(muse)).toMatchObject({ title: "Wrong", album: "Wrong" })
          expect((yield* now(muse)).tags.title).toBe("Night Ferry")
        }),
      native,
    ),
  )

  it.effect("goes into the Library together with a normalised cover", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse, PATH, {}, 2000)
          yield* edit(muse, { title: "Night Ferry" })
          yield* setTags(muse, PATH, { title: "Wrong", label: "Undertow" })
          yield* trackWhen(muse, PATH, (t) => t.tags.label === "Undertow")
          const before = yield* muse.engine.readCover(muse.abs(PATH))
          const { path } = yield* muse.client.Approve({ path: PATH })
          expect((yield* inFile(muse, path)).title).toBe("Night Ferry")
          expect((yield* muse.engine.readCover(muse.abs(path)))!.bytes).not.toEqual(before!.bytes)
          yield* undoLast(muse)
          expect((yield* inFile(muse)).title).toBe("Wrong")
          expect((yield* muse.engine.readCover(muse.abs(PATH)))!.bytes).toEqual(before!.bytes)
        }),
      native,
    ),
  )

  it.effect("belongs to the recording, so it follows it through the Library and to its other files", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/WIP/a.aiff")
        yield* trackWhen(muse, "Inbox/WIP/a.aiff", (t) => t.lane === "ready")
        yield* edit(muse, { title: "Night Ferry" }, "Inbox/WIP/a.aiff")
        const { path } = yield* muse.client.Approve({ path: "Inbox/WIP/a.aiff" })
        yield* muse.client.Unprocess({ path })
        const back = "Inbox/WIP/Noor Hask - Night Ferry.aiff"
        expect((yield* trackWhen(muse, back, (t) => t.state === "read")).origins.title).toBe("You")
        // The same recording in another format.
        muse.place("Inbox/WIP/b.aiff", { freq: 440 })
        muse.emit("Inbox/WIP/b.aiff")
        expect((yield* trackWhen(muse, "Inbox/WIP/b.aiff", (t) => t.state === "read")).origins.title).toBe("You")
        yield* edit(muse, { title: "Day Ferry" }, back)
        yield* trackWhen(muse, "Inbox/WIP/b.aiff", (t) => t.tags.title === "Day Ferry")
      }),
    ),
  )

  it.effect("keeps what else is in the Work’s file", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const name = readdirSync(muse.abs(".muse/works"))[0]!
          const file = muse.abs(`.muse/works/${name}`)
          writeFileSync(file, `# by hand\nmood: late\n${readFileSync(file, "utf8")}`)
          yield* edit(muse, { title: "Night Ferry", album: null })
          const text = readFileSync(file, "utf8")
          expect(text).toContain("# by hand\nmood: late\n")
          expect(text).toContain("edits:\n  title: Night Ferry\n  album: null\n")
          yield* undoLast(muse)
          expect(readFileSync(file, "utf8")).not.toContain("edits")
        }),
      native,
    ),
  )

  it.effect("written by hand counts, and nonsense doesn’t", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const file = muse.abs(`.muse/works/${readdirSync(muse.abs(".muse/works"))[0]!}`)
          writeFileSync(file, `${readFileSync(file, "utf8")}edits:\n  date: 1999\n  title: [a]\n  bogus: x\n`)
          yield* setTags(muse, PATH, { label: "Undertow" })
          const track = yield* trackWhen(muse, PATH, (t) => t.tags.label === "Undertow")
          expect(track.tags).toMatchObject({ title: "Oxbow", date: "1999" })
          expect(track.origins).toMatchObject({ title: "File", date: "You" })
        }),
      native,
    ),
  )
})

describe("undoing an edit", () => {
  it.effect("puts back the tags and the Origins, one edit at a time", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const before = yield* inFile(muse)
          yield* edit(muse, { title: "One", label: "Undertow" })
          yield* edit(muse, { title: "Two" })
          expect(yield* muse.history).toMatchObject([
            { action: "edit", from: PATH, to: PATH, undoable: true },
            { action: "edit", undoable: true },
          ])
          expect(yield* undoLast(muse)).toMatchObject({ action: "edit", count: 1, batch: null, refused: [] })
          expect(yield* now(muse)).toMatchObject({
            tags: { title: "One" },
            origins: { title: "You", label: "You" },
          })
          yield* undoLast(muse)
          expect(yield* inFile(muse)).toEqual(before)
          expect(yield* now(muse)).toMatchObject({ tags: { title: "Oxbow" }, origins: { title: "File", label: null } })
        }),
      native,
    ),
  )

  it.effect("of an approved track waits for the approval to be undone", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const { entry } = (yield* edit(muse, { album: "Mine" }))!
          const { path } = yield* muse.client.Approve({ path: PATH })
          expect((yield* muse.history).map(({ action, undoable }) => [action, undoable])).toEqual([
            ["approve", true],
            ["edit", false],
          ])
          expect((yield* Effect.flip(muse.client.Undo({ entry })))._tag).toBe("NotReady")
          expect((yield* inFile(muse, path)).album).toBe("Mine")
          yield* undoLast(muse)
          yield* undoLast(muse)
          expect((yield* inFile(muse)).album).toBe("Demos")
        }),
      native,
    ),
  )

  it.effect("refuses when the tags changed since", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const { entry } = (yield* edit(muse, { title: "One" }))!
          yield* edit(muse, { title: "Two" })
          const reason = "tone.mp3 has different tags now."
          expect(yield* Effect.flip(muse.client.Undo({ entry }))).toMatchObject({ reason })
          // Back to what the file said first, but as the user's own.
          yield* edit(muse, { title: "Oxbow" })
          expect(yield* Effect.flip(muse.client.Undo({ entry }))).toMatchObject({ reason })
          yield* setTags(muse, PATH, { title: "Elsewhere" })
          expect(yield* Effect.flip(undoLast(muse))).toMatchObject({ reason })
        }),
      native,
    ),
  )
})

describe("an edit the app crashes in", () => {
  it.effect.each([0, 1, 2, 3, 4, 5])("after %i writes happened whole or not at all", (count) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { album: "Mine" })
          muse.crashAfterWrites(count)
          yield* Effect.forkChild(edit(muse, { title: "X", album: "Y" }))
          yield* until(
            muse,
            "the crash",
            Effect.sync(() => muse.hasCrashed()),
          )
          yield* muse.breathe(100)
          yield* muse.recover
          const track = yield* trackWhen(muse, PATH, (t) => t.state === "read")
          const isDone = track.tags.title === "X"
          expect(track.tags).toMatchObject(isDone ? { title: "X", album: "Y" } : { title: "Oxbow", album: "Mine" })
          expect(track.origins).toMatchObject({ title: isDone ? "You" : "File", album: "You" })
          expect(yield* inFile(muse)).toMatchObject(isDone ? { title: "X", album: "Y" } : { title: "Oxbow" })
          expect(readdirSync(muse.abs("Inbox/WIP"))).toEqual(["tone.mp3"])
          const [last] = yield* muse.history
          if (count > 0) expect(last!.state).toBe(isDone ? "done" : "failed")
          if (isDone) yield* undoLast(muse)
          expect((yield* trackWhen(muse, PATH, (t) => t.state === "read")).tags.title).toBe("Oxbow")
        }),
      native,
    ),
  )
})

describe("an edit whose Journal entry was never finished", () => {
  /** As if the app had died, or the disk refused, before the entry's last write. */
  const unfinish = (muse: Harness, entry: string) => {
    const file = muse.abs(`.muse/journal/${entry}.yaml`)
    writeFileSync(file, readFileSync(file, "utf8").replace("state: done", "state: started"))
  }

  it.effect("doesn’t take a later edit with it", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const { entry } = (yield* edit(muse, { title: "One" }))!
          yield* edit(muse, { title: "Two" })
          unfinish(muse, entry)
          yield* muse.restart
          const track = yield* trackWhen(muse, PATH, (t) => t.state === "read")
          expect(track).toMatchObject({ tags: { title: "Two" }, origins: { title: "You" } })
        }),
      native,
    ),
  )

  it.effect.each(["approved", "gone"])("is kept when the file is %s", (what) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          const { entry } = (yield* edit(muse, { title: "One" }))!
          if (what === "approved") yield* muse.client.Approve({ path: PATH })
          else rmSync(muse.abs(PATH))
          unfinish(muse, entry)
          yield* muse.restart
          yield* muse.pass(1_000)
          expect(muse.works().join()).toContain("title: One")
          if (what === "approved") expect((yield* muse.history).at(-1)).toMatchObject({ action: "edit", state: "done" })
        }),
      native,
    ),
  )
})

describe("the Work’s file", () => {
  it.effect.each([
    ["can’t be read", "edits: [", "ChangeFailed"],
    ["was changed by hand", "edits:\n  title: By hand\n", "NotReady"],
  ] as const)("that %s since the track was shown stops an approval", ([, text, tag]) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse)
          yield* edit(muse, { title: "Night Ferry" })
          yield* setTags(muse, PATH, { title: "Wrong", label: "Undertow" })
          yield* trackWhen(muse, PATH, (t) => t.tags.label === "Undertow")
          writeFileSync(muse.abs(`.muse/works/${readdirSync(muse.abs(".muse/works"))[0]!}`), text)
          expect((yield* Effect.flip(muse.client.Approve({ path: PATH })))._tag).toBe(tag)
          expect(muse.exists(PATH)).toBe(true)
          if (tag === "NotReady") yield* trackWhen(muse, PATH, (t) => t.tags.title === "By hand")
        }),
      native,
    ),
  )
})

describe("approving every Ready track", () => {
  const ready = (muse: Harness, ...names: string[]) =>
    Effect.gen(function* () {
      const paths = names.map((name) => `Inbox/WIP/${name}.aiff`)
      for (const [n, name] of names.entries()) yield* put(muse, paths[n]!, { title: name, freq: 300 + n * 10 })
      yield* muse.inboxWhen((s) => paths.every((path) => s.tracks.some((t) => t.path === path && t.lane === "ready")))
      return paths
    })

  it.effect("moves them all, and one undo brings them all back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const paths = yield* ready(muse, "A", "B", "C")
        const { batch, approved, refused } = yield* muse.client.ApproveAll({ paths: [...paths, paths[0]!] })
        expect(approved.map(({ path }) => path)).toEqual(["A", "B", "C"].map((t) => `Library/Noor Hask - ${t}.aiff`))
        expect(refused).toEqual([])
        expect(files(muse)).toHaveLength(3)
        expect((yield* muse.history).map(({ undoable }) => undoable)).toEqual([true, true, true])

        expect(yield* undoLast(muse)).toMatchObject({ action: "approve", count: 3, batch, refused: [] })
        expect(files(muse)).toEqual(paths)
        expect((yield* Effect.flip(muse.client.Undo({ entry: batch })))._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect("each can be undone by name, and the batch undoes the rest, after a restart too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const paths = yield* ready(muse, "A", "B", "C")
        const { batch, approved } = yield* muse.client.ApproveAll({ paths })
        expect(yield* muse.client.Undo({ entry: approved[1]!.entry })).toMatchObject({ count: 1, from: paths[1] })
        yield* muse.restart
        expect(yield* muse.client.Undo({ entry: batch })).toMatchObject({ count: 2 })
        expect(files(muse)).toEqual(paths)
      }),
    ),
  )

  it.effect("what can’t be is named and left, and doesn’t stop the rest", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const paths = yield* ready(muse, "A", "B", "C")
        muse.place("Library/Noor Hask - A.aiff", "someone else’s")
        const bare = "Inbox/WIP/bare.aiff"
        yield* put(muse, bare, { freq: 500, cover: null })
        yield* trackWhen(muse, bare, (t) => t.lane === "attention")
        const result = yield* muse.client.ApproveAll({ paths: [bare, "Inbox/WIP/gone.aiff", ...paths] })
        expect(result.approved).toHaveLength(2)
        expect(result.refused.map(({ path, error }) => [path, error._tag])).toEqual([
          [bare, "NotReady"],
          [paths[0], "NameTaken"],
          ["Inbox/WIP/gone.aiff", "NotReady"],
        ])
        expect(muse.exists(paths[0]!)).toBe(true)
      }),
    ),
  )

  it.effect("none at all is not an error", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        expect(yield* muse.client.ApproveAll({ paths: [] })).toMatchObject({ approved: [], refused: [] })
        expect(yield* muse.history).toEqual([])
      }),
    ),
  )

  it.effect("of two files of one recording, the better gets in and the other never replaces it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        // Put there by the user, so Muse leaves both.
        for (const path of ["Cold storage/a.mp3", "Cold storage/b.aiff"]) {
          yield* put(muse, path)
          yield* muse.client.Restore({ path })
        }
        const paths = ["Inbox/Other/a.mp3", "Inbox/Other/b.aiff"]
        yield* muse.inboxWhen((s) => s.tracks.filter((t) => t.lane === "ready").length === 2)
        const { approved, refused } = yield* muse.client.ApproveAll({ paths })
        expect(approved.map(({ path }) => path)).toEqual(["Library/Noor Hask - Oxbow.aiff"])
        expect(refused).toMatchObject([{ path: paths[0], error: { _tag: "NotReady" } }])
        expect(files(muse)).toContain("Library/Noor Hask - Oxbow.aiff")
      }),
    ),
  )

  it.effect("never swaps a Keeper that rekordbox has", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        const path = "Inbox/Beatport/new.aiff"
        yield* put(muse, path)
        yield* trackWhen(muse, path, (t) => t.state === "read")
        const { approved, refused } = yield* muse.client.ApproveAll({ paths: [path] })
        expect(approved).toEqual([])
        expect(refused).toMatchObject([{ error: { _tag: "NotReady" } }])
        expect(files(muse)).toContain(KEEPER)
      }),
    ),
  )

  it.effect("⌘Z leaves what rekordbox has since taken, and undoes the rest", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* muse.open
        const paths = yield* ready(muse, "A", "B")
        const { approved, batch } = yield* muse.client.ApproveAll({ paths })
        muse.setRekordbox([approved[0]!.path])
        const { count, refused } = yield* muse.client.Undo({ entry: batch })
        expect(count).toBe(1)
        expect(refused).toMatchObject([{ path: approved[0]!.path, error: { _tag: "NotReady" } }])
        expect(files(muse)).toEqual([paths[1], approved[0]!.path])
        yield* muse.client.Undo({ entry: approved[0]!.entry })
        expect(files(muse)).toEqual(paths)
      }),
    ),
  )

  it.effect("an undo meanwhile waits, then undoes all of it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const paths = yield* ready(muse, "A", "B", "C")
        const [, undone] = yield* Effect.all([muse.client.ApproveAll({ paths }), undoLast(muse)], {
          concurrency: "unbounded",
        })
        expect(undone.count).toBe(3)
        expect(files(muse)).toEqual(paths)
      }),
    ),
  )
})
