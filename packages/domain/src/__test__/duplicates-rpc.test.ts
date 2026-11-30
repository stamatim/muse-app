import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { copyFileSync, linkSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { convertWavToAiff } from "@muse/identity"
import type { InboxState } from "@muse/contract"
import { parse, stringify } from "yaml"

import { FileMoveFailed } from "../errors.ts"
import { sha256 } from "../journal.ts"
import { type Harness, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const FIXTURES = new URL("../../../../crates/identity/tests/fixtures/", import.meta.url)

type Options = { readonly freq?: number; readonly title?: string; readonly cover?: number | null }

/** Puts a file in any room. The fake native module keys tags by audio, so every copy has the same ones. */
const put = (muse: Harness, path: string, { freq = 440, title = "Oxbow", cover = 800 }: Options = {}) =>
  Effect.gen(function* () {
    muse.place(path, { freq })
    yield* muse.engine.writeTags(muse.abs(path), { title, artist: "Noor Hask", hasCover: false })
    if (cover) yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", cover, cover))
    muse.emit(path)
  })

const files = (muse: Harness): string[] =>
  ["Inbox", "Library", "Cold storage"]
    .flatMap((room) =>
      readdirSync(muse.abs(room), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(muse.vault.length + 1)),
    )
    .sort()

const bytes = (muse: Harness, path: string) => sha256(readFileSync(muse.abs(path)))

/** Lets time pass until something is so. */
const until = <E>(muse: Harness, what: string, check: Effect.Effect<boolean, E>) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 150; turn++) {
      if (yield* check) return
      yield* muse.pass(500)
    }
    throw new Error(`Never happened: ${what}. Files: ${files(muse).join(", ")}`)
  })

const filesBecome = (muse: Harness, expected: readonly string[]) =>
  until(
    muse,
    expected.join(", "),
    Effect.sync(() => JSON.stringify(files(muse)) === JSON.stringify([...expected].sort())),
  ).pipe(
    // Whatever Muse does, it has finished doing it.
    Effect.andThen(muse.pass(1_000)),
  )

const staysSo = (muse: Harness, expected: readonly string[]) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 12; turn++) yield* muse.pass(500)
    expect(files(muse)).toEqual([...expected].sort())
  })

const seen = (muse: Harness, path: string, check: (track: InboxState["tracks"][number]) => boolean = () => true) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && t.state === "read" && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const libraryRead = (muse: Harness) => muse.inboxWhen((s) => s.libraryLeft === 0)

const summary = (muse: Harness) =>
  Effect.map(muse.history, (entries) => entries.map(({ action, state, undoable }) => [action, state, undoable]))

const coldWhen = (muse: Harness, check: (path: readonly string[]) => boolean) =>
  until(
    muse,
    "Cold storage listing",
    Effect.map(muse.coldStorage, (tracks) => check(tracks.map(({ path }) => path))),
  ).pipe(Effect.andThen(muse.coldStorage))

const KEEPER = "Library/Noor Hask - Oxbow.mp3"
const BETTER = "Library/Noor Hask - Oxbow.aiff"

/** A vault with one Keeper in it. */
const withKeeper = (muse: Harness, path = KEEPER, options?: Options) =>
  Effect.gen(function* () {
    yield* put(muse, path, options)
    yield* muse.open
    yield* libraryRead(muse)
  })

describe("a Duplicate in the same format", () => {
  it.effect("goes to Cold storage on its own, and the Keeper is untouched", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        const keeper = bytes(muse, KEEPER)
        yield* put(muse, "Inbox/Downtify/oxbow again.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/oxbow again.mp3"])
        expect(bytes(muse, KEEPER)).toBe(keeper)
        expect((yield* muse.currentInbox).tracks).toEqual([])
        expect(yield* muse.history).toMatchObject([
          {
            action: "duplicate",
            from: "Inbox/Downtify/oxbow again.mp3",
            to: "Cold storage/Duplicates/oxbow again.mp3",
            replaced: null,
            state: "done",
            undoable: true,
          },
        ])
        expect(yield* muse.coldStorage).toEqual([
          {
            path: "Cold storage/Duplicates/oxbow again.mp3",
            fileName: "oxbow again.mp3",
            reason: "duplicate",
            read: true,
            title: "Oxbow",
            artist: "Noor Hask",
            format: "mp3",
            durationSecs: 1,
            keeper: { path: KEEPER, format: "mp3" },
          },
        ])
      }),
    ),
  )

  it.effect("goes there even when it still needs tags", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse, KEEPER, { cover: null })
        yield* put(muse, "Inbox/Beatport/x.mp3", { cover: null })
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
      }),
    ),
  )

  it.effect("that arrived while Muse was closed goes there too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* muse.stop
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* muse.restart
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
      }),
    ),
  )

  it.effect("of a file added to the Library by hand, in a subfolder, is caught", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Library/Old sets/by hand.mp3")
        yield* libraryRead(muse)
        yield* put(muse, "Inbox/Other/x.mp3")
        yield* filesBecome(muse, ["Library/Old sets/by hand.mp3", "Cold storage/Duplicates/x.mp3"])
      }),
    ),
  )

  it.effect("gets a number when Cold storage has that name already", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        muse.place("Cold storage/Duplicates/x.mp3", "something else")
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x (2).mp3", "Cold storage/Duplicates/x.mp3"])
        expect(muse.read("Cold storage/Duplicates/x.mp3")).toBe("something else")
      }),
    ),
  )

  it.effect("of another Inbox file goes there, and the one with more fields stays", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        // Beatport needs an ISRC and a label, which this track doesn't have.
        yield* put(muse, "Inbox/Beatport/a.mp3")
        yield* seen(muse, "Inbox/Beatport/a.mp3")
        yield* put(muse, "Inbox/WIP/b.mp3")
        yield* filesBecome(muse, ["Inbox/WIP/b.mp3", "Cold storage/Duplicates/a.mp3"])
      }),
    ),
  )

  it.effect("of another Inbox file with the same fields: the older one stays", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Inbox/WIP/b older.mp3")
        yield* put(muse, "Inbox/WIP/a newer.mp3")
        utimesSync(muse.abs("Inbox/WIP/b older.mp3"), 1_000, 1_000)
        utimesSync(muse.abs("Inbox/WIP/a newer.mp3"), 2_000, 2_000)
        yield* muse.open
        yield* filesBecome(muse, ["Inbox/WIP/b older.mp3", "Cold storage/Duplicates/a newer.mp3"])
        yield* staysSo(muse, ["Inbox/WIP/b older.mp3", "Cold storage/Duplicates/a newer.mp3"])
      }),
    ),
  )

  it.effect("of another Inbox file goes there, whatever other format waits beside them", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        for (const [n, name] of ["oldest.aiff", "older.mp3", "newer.mp3"].entries()) {
          yield* put(muse, `Inbox/WIP/${name}`)
          utimesSync(muse.abs(`Inbox/WIP/${name}`), 1_000 + n, 1_000 + n)
        }
        yield* muse.open
        const left = ["Inbox/WIP/oldest.aiff", "Inbox/WIP/older.mp3", "Cold storage/Duplicates/newer.mp3"]
        yield* filesBecome(muse, left)
        yield* staysSo(muse, left)
      }),
    ),
  )

  it.effect("of a file the user put back in the Inbox goes there, even if it is older", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        utimesSync(muse.abs(KEEPER), 2_000, 2_000)
        const { path } = yield* muse.client.Unprocess({ path: KEEPER })
        muse.place("Inbox/WIP/older.mp3", { freq: 440 })
        utimesSync(muse.abs("Inbox/WIP/older.mp3"), 1_000, 1_000)
        muse.emit("Inbox/WIP/older.mp3")
        yield* filesBecome(muse, [path, "Cold storage/Duplicates/older.mp3"])
      }),
    ),
  )

  it.effect("ten copies leave one", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        for (let n = 0; n < 10; n++) yield* put(muse, `Inbox/WIP/${n}.mp3`)
        yield* muse.open
        yield* until(
          muse,
          "one left",
          Effect.sync(() => muse.list("Inbox/WIP").length === 1),
        )
        yield* muse.pass(3_000)
        expect(muse.list("Inbox/WIP")).toHaveLength(1)
        expect(muse.list("Cold storage/Duplicates")).toHaveLength(9)
      }),
    ),
  )

  it.effect("of something only in Cold storage is an ordinary arrival", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Cold storage/Replaced/x.mp3")
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* staysSo(muse, ["Cold storage/Replaced/x.mp3", "Inbox/WIP/x.mp3"])
      }),
    ),
  )

  it.effect("two files that won’t decode are not each other’s Duplicates", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place("Library/a.mp3", "not audio")
        yield* muse.open
        muse.place("Inbox/WIP/b.mp3", "not audio")
        muse.emit("Inbox/WIP/b.mp3")
        yield* staysSo(muse, ["Inbox/WIP/b.mp3", "Library/a.mp3"])
      }),
    ),
  )

  it.effect("a conflict copy or hidden file in the Library is nobody’s Keeper", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const conflict = "Library/x.sync-conflict-20261127-101500-ABCDEF7.mp3"
        yield* put(muse, conflict)
        yield* put(muse, "Library/.stversions/x.mp3")
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* staysSo(muse, ["Inbox/WIP/x.mp3", conflict, "Library/.stversions/x.mp3"])
      }),
    ),
  )
})

describe("what counts as the same Work", () => {
  const alike = (muse: Harness, source: string) =>
    Effect.gen(function* () {
      yield* withKeeper(muse)
      const path = `Inbox/${source}/reencoded.mp3`
      yield* put(muse, path, { freq: 441, title: "Something else" })
      muse.identity.makeAlike(muse.abs(KEEPER), muse.abs(path))
      yield* muse.pass(0)
      return path
    })

  it.effect("two encodes of one recording do", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* alike(muse, "Downtify")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/reencoded.mp3"])
      }),
    ),
  )

  it.effect("a new mixdown of a WIP doesn’t, however close", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const path = yield* alike(muse, "WIP")
        yield* seen(muse, path)
        yield* staysSo(muse, [KEEPER, path])
        expect((yield* seen(muse, path)).keeper).toBe(null)
      }),
    ),
  )

  it.effect("nor does an arrival that is close to a WIP in the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/WIP/v1.mp3")
        yield* seen(muse, "Inbox/WIP/v1.mp3")
        yield* muse.client.Approve({ path: "Inbox/WIP/v1.mp3" })
        yield* put(muse, "Inbox/Other/v2.mp3", { freq: 441, title: "V2" })
        muse.identity.makeAlike(muse.abs(KEEPER), muse.abs("Inbox/Other/v2.mp3"))
        yield* seen(muse, "Inbox/Other/v2.mp3")
        yield* staysSo(muse, ["Inbox/Other/v2.mp3", KEEPER])
      }),
    ),
  )

  it.effect("the very same WIP file sent twice does", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
      }),
    ),
  )

  it.effect("the same tags and name don’t", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/Noor Hask - Oxbow.mp3", { freq: 700 })
        yield* seen(muse, "Inbox/WIP/Noor Hask - Oxbow.mp3")
        yield* staysSo(muse, [KEEPER, "Inbox/WIP/Noor Hask - Oxbow.mp3"])
      }),
    ),
  )

  it.effect("with the real native module, an AIFF replaces the MP3 of the same recording", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          const copyIn = (fixture: string, path: string) =>
            Effect.gen(function* () {
              mkdirSync(dirname(muse.abs(path)), { recursive: true })
              if (path.endsWith(".aiff")) convertWavToAiff(new URL(fixture, FIXTURES).pathname, muse.abs(path))
              else copyFileSync(new URL(fixture, FIXTURES), muse.abs(path))
              const jpeg = yield* picture("jpeg", 2000, 2000)
              yield* muse.engine.writeTags(muse.abs(path), { title: "Oxbow", artist: "Noor Hask", hasCover: false })
              yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", jpeg)
              muse.emit(path)
            })
          yield* copyIn("song.mp3", KEEPER)
          yield* copyIn("tone.mp3", "Library/another.mp3")
          yield* muse.open
          yield* libraryRead(muse)
          const old = bytes(muse, KEEPER)
          yield* copyIn("song.wav", "Inbox/Other/x.aiff")
          const replaced = "Cold storage/Replaced/Noor Hask - Oxbow.mp3"
          yield* filesBecome(muse, [BETTER, "Library/another.mp3", replaced])
          expect(bytes(muse, replaced)).toBe(old)
          yield* muse.client.Undo({ entry: null })
          yield* staysSo(muse, ["Inbox/Other/x.aiff", KEEPER, "Library/another.mp3"])
          expect(bytes(muse, KEEPER)).toBe(old)
        }),
      { native: true },
    ),
  )
})

describe("a better format", () => {
  const REPLACED = "Cold storage/Replaced/Noor Hask - Oxbow.mp3"

  it.effect("replaces the Keeper on its own once it is Ready", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        const old = bytes(muse, KEEPER)
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* filesBecome(muse, [BETTER, REPLACED])
        expect(bytes(muse, REPLACED)).toBe(old)
        expect(yield* muse.history).toMatchObject([
          { action: "replace", from: "Inbox/WIP/x.aiff", to: BETTER, replaced: KEEPER, state: "done", undoable: true },
        ])
        expect(yield* muse.coldStorage).toMatchObject([
          { path: REPLACED, reason: "replaced", keeper: { path: BETTER, format: "aiff" } },
        ])
      }),
    ),
  )

  it.effect("waits in the Inbox while a Required field is missing, and says what it will replace", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse, KEEPER, { cover: null })
        const path = "Inbox/WIP/x.aiff"
        yield* put(muse, path, { cover: null })
        const track = yield* seen(muse, path, (t) => t.keeper !== null)
        expect(track).toMatchObject({ lane: "attention", keeper: { path: KEEPER, format: "mp3" } })
        yield* staysSo(muse, [KEEPER, path])
        yield* muse.client.SetCover({ path, image: yield* picture("jpeg", 800, 800) })
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect("takes over from every copy in the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Library/one/x.mp3")
        yield* put(muse, "Library/two/x.mp3")
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* filesBecome(muse, [BETTER, "Cold storage/Replaced/x (2).mp3", "Cold storage/Replaced/x.mp3"])
        yield* muse.client.Undo({ entry: null })
        expect(files(muse)).toEqual(["Inbox/WIP/x.aiff", "Library/one/x.mp3", "Library/two/x.mp3"])
      }),
    ),
  )

  it.effect.each([
    ["wav", "mp3", "replaces"],
    ["flac", "m4a", "replaces"],
    ["aiff", "wav", "replaces"],
    ["aiff", "flac", "replaces"],
    ["mp3", "aiff", "is a Duplicate"],
    ["mp3", "wav", "is a Duplicate"],
    ["wav", "aiff", "is a Duplicate"],
    ["m4a", "mp3", "is a Duplicate"],
    ["flac", "wav", "is a Duplicate"],
  ] as const)("a %s with a %s Keeper %s", ([arrival, keeper, outcome]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse, `Library/k.${keeper}`)
        yield* put(muse, `Inbox/WIP/x.${arrival}`)
        yield* filesBecome(
          muse,
          outcome === "replaces"
            ? [`Library/Noor Hask - Oxbow.${arrival}`, `Cold storage/Replaced/k.${keeper}`]
            : [`Library/k.${keeper}`, `Cold storage/Duplicates/x.${arrival}`],
        )
      }),
    ),
  )

  it.effect("two formats waiting in the Inbox both stay, until one is approved", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* put(muse, "Inbox/Beatport/x.aiff")
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* seen(muse, "Inbox/Beatport/x.aiff")
        yield* staysSo(muse, ["Inbox/Beatport/x.aiff", "Inbox/WIP/x.mp3"])
        yield* muse.client.Approve({ path: "Inbox/WIP/x.mp3" })
        // The AIFF still needs an ISRC and a label.
        yield* staysSo(muse, ["Inbox/Beatport/x.aiff", KEEPER])
        yield* muse.client.Unprocess({ path: KEEPER })
        yield* put(muse, "Library/x.aiff")
        yield* filesBecome(muse, [
          "Inbox/WIP/Noor Hask - Oxbow.mp3",
          "Library/x.aiff",
          "Cold storage/Duplicates/x.aiff",
        ])
      }),
    ),
  )

  it.effect("stays in the Ready lane when its name is taken by another track", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, BETTER, { freq: 900, title: "Other" })
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* seen(muse, "Inbox/WIP/x.aiff", (t) => t.keeper !== null)
        yield* staysSo(muse, ["Inbox/WIP/x.aiff", BETTER, KEEPER])
        expect(yield* muse.history).toEqual([])
        expect(yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/x.aiff" }))).toMatchObject({
          _tag: "NameTaken",
        })
      }),
    ),
  )

  it.effect.each([
    ["the Keeper can’t be moved", (from: string) => from.includes("Library")],
    ["it can’t be moved itself", (from: string) => from.includes("Inbox")],
  ] as const)("changes nothing when %s, and doesn’t keep trying", ([, refuses]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        muse.onMove((from, to) =>
          refuses(from) ? Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })) : Effect.void,
        )
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* until(
          muse,
          "an attempt",
          Effect.map(muse.history, (all) => all.length > 0),
        )
        yield* put(muse, "Inbox/WIP/unrelated.mp3", { freq: 900, title: "Unrelated" })
        yield* staysSo(muse, ["Inbox/WIP/unrelated.mp3", "Inbox/WIP/x.aiff", KEEPER])
        expect(yield* muse.history).toMatchObject([{ action: "replace", state: "failed", reason: "disk full" }])
        muse.onMove(() => Effect.void)
        yield* muse.client.Approve({ path: "Inbox/WIP/x.aiff" })
        expect(files(muse)).toEqual([REPLACED, "Inbox/WIP/unrelated.mp3", BETTER])
      }),
    ),
  )

  it.effect("leaves a Library file alone that became something else in the meantime", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        // No event: the domain still believes this is the Keeper.
        muse.place(KEEPER, { freq: 900 })
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* seen(muse, "Inbox/WIP/x.aiff")
        yield* staysSo(muse, ["Inbox/WIP/x.aiff", KEEPER])
        expect(yield* muse.history).toEqual([])
      }),
    ),
  )

  it.effect("finds a Keeper that was renamed in Finder", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        muse.move(KEEPER, "Library/NOOR HASK - oxbow.mp3", "arrival first")
        yield* libraryRead(muse)
        yield* muse.pass(3_000)
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* filesBecome(muse, [BETTER, "Cold storage/Replaced/NOOR HASK - oxbow.mp3"])
        expect(yield* muse.history).toMatchObject([{ action: "replace", state: "done" }])
      }),
    ),
  )

  it.effect("has no Keeper to replace once that was deleted in Finder", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        muse.remove(KEEPER)
        yield* muse.pass(1_000)
        yield* put(muse, "Inbox/WIP/x.aiff")
        expect((yield* seen(muse, "Inbox/WIP/x.aiff")).keeper).toBe(null)
        yield* staysSo(muse, ["Inbox/WIP/x.aiff"])
      }),
    ),
  )
})

describe("approving", () => {
  it.effect("waits until the whole Library has been read", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* put(muse, "Library/new.mp3", { freq: 900 })
        yield* muse.breathe(50)
        expect(yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/x.mp3" }))).toMatchObject({
          _tag: "NotReady",
          reason: "Muse is still reading the Library to check for duplicates. 1 file to go.",
        })
        yield* muse.pass(1_000)
        expect((yield* muse.currentInbox).libraryLeft).toBe(1)
        yield* libraryRead(muse)
        yield* muse.client.Approve({ path: "Inbox/WIP/x.mp3" })
      }),
    ),
  )

  it.effect.each([
    ["an empty", ""],
    ["a broken", "not audio"],
  ])("doesn’t wait for %s file", ([, contents]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place("Library/a.mp3", contents)
        yield* muse.open
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* muse.client.Approve({ path: "Inbox/WIP/x.mp3" })
      }),
    ),
  )

  it.effect("counts down to nothing when the last file turns out to be empty", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place("Library/empty.mp3", "")
        yield* muse.open
        yield* libraryRead(muse)
      }),
    ),
  )

  it.effect("doesn’t wait for a Library file that is read again after a change", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3", { freq: 900, title: "Other" })
        yield* seen(muse, "Inbox/WIP/x.mp3")
        muse.place(KEEPER, { freq: 500 })
        muse.emit(KEEPER)
        yield* muse.breathe(50)
        yield* muse.client.Approve({ path: "Inbox/WIP/x.mp3" })
      }),
    ),
  )

  it.effect("several in a row never waits", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        for (let n = 0; n < 5; n++) yield* put(muse, `Inbox/WIP/${n}.mp3`, { freq: 300 + 30 * n, title: `T${n}` })
        yield* muse.inboxWhen((s) => s.tracks.filter((t) => t.lane === "ready").length === 5)
        for (let n = 0; n < 5; n++) {
          const { path } = yield* muse.client.Approve({ path: `Inbox/WIP/${n}.mp3` })
          muse.emit(path)
        }
        expect(muse.list("Library")).toHaveLength(5)
        const probes = muse.identity.probeCalls()
        yield* muse.pass(3_000)
        yield* muse.pass(3_000)
        expect(muse.identity.probeCalls()).toBe(probes)
      }),
    ),
  )
})

describe("undoing", () => {
  it.effect("a Duplicate puts it back, and Muse leaves it there, even after a restart", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        const path = "Inbox/WIP/x.mp3"
        yield* put(muse, path)
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
        expect(yield* muse.client.Undo({ entry: null })).toMatchObject({ action: "duplicate", state: "undone" })
        yield* staysSo(muse, [path, KEEPER])
        expect((yield* seen(muse, path)).keeper).toEqual({ path: KEEPER, format: "mp3" })
        yield* muse.restart
        yield* seen(muse, path)
        yield* staysSo(muse, [path, KEEPER])
        expect(yield* summary(muse)).toEqual([["duplicate", "undone", false]])
        // Other fields in the work file are still there.
        expect(muse.works().map((text) => Object.keys(parse(text)).sort())).toEqual([
          ["identity", "leaveAlone", "sources"],
        ])
      }),
    ),
  )

  it.effect("also under a new name, when the old one was taken", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
        yield* put(muse, "Inbox/WIP/x.mp3", { freq: 900, title: "Other" })
        yield* seen(muse, "Inbox/WIP/x.mp3")
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, ["Inbox/WIP/x (2).mp3", "Inbox/WIP/x.mp3", KEEPER])
      }),
    ),
  )

  it.effect("holds after another machine takes over", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
        yield* muse.client.Undo({ entry: null })
        yield* muse.stop
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        expect((yield* other.writer)!.role).toBe("writer")
        yield* staysSo(muse, ["Inbox/WIP/x.mp3", KEEPER])
      }),
    ),
  )

  it.effect("then approving makes the arrival the Keeper, and that can be undone too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        const path = "Inbox/WIP/x.mp3"
        yield* put(muse, path)
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
        yield* muse.client.Undo({ entry: null })
        writeFileSync(muse.abs("Library/marker.txt"), "x")
        yield* muse.client.Approve({ path })
        // It takes the very name the old Keeper had.
        const replaced = "Cold storage/Replaced/Noor Hask - Oxbow.mp3"
        expect(files(muse)).toEqual([replaced, KEEPER, "Library/marker.txt"])
        expect((yield* muse.history)[0]).toMatchObject({ action: "approve", from: path, to: KEEPER, replaced: KEEPER })
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, [path, KEEPER, "Library/marker.txt"])
        yield* muse.client.Approve({ path })
        // The path is free again, so what comes there next is new.
        yield* put(muse, path)
        yield* filesBecome(muse, ["Cold storage/Duplicates/x.mp3", replaced, KEEPER, "Library/marker.txt"])
      }),
    ),
  )

  it.effect("a swap puts both files back, and Muse leaves them there, even after a restart", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse, KEEPER)
        const path = "Inbox/WIP/x.aiff"
        yield* put(muse, path)
        yield* filesBecome(muse, [BETTER, "Cold storage/Replaced/Noor Hask - Oxbow.mp3"])
        expect(yield* muse.client.Undo({ entry: null })).toMatchObject({ action: "replace", state: "undone" })
        yield* staysSo(muse, [path, KEEPER])
        yield* muse.restart
        yield* seen(muse, path)
        yield* staysSo(muse, [path, KEEPER])
        yield* muse.client.Approve({ path })
        expect(files(muse)).toEqual(["Cold storage/Replaced/Noor Hask - Oxbow.mp3", BETTER])
      }),
    ),
  )

  it.effect("a swap changes nothing when one of the two can’t go back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.aiff")
        const swapped = [BETTER, "Cold storage/Replaced/Noor Hask - Oxbow.mp3"]
        yield* filesBecome(muse, swapped)
        muse.onMove((from, to) =>
          from.includes("Cold storage")
            ? Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" }))
            : Effect.void,
        )
        expect((yield* Effect.flip(muse.client.Undo({ entry: null })))._tag).toBe("ChangeFailed")
        yield* staysSo(muse, swapped)
        muse.onMove(() => Effect.void)
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, ["Inbox/WIP/x.aiff", KEEPER])
      }),
    ),
  )

  it.effect("an un-process is refused once another file has become the Keeper", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        const { entry } = yield* muse.client.Unprocess({ path: KEEPER })
        yield* put(muse, "Library/x.aiff")
        yield* muse.pass(3_000)
        yield* libraryRead(muse)
        yield* muse.pass(1_000)
        const before = files(muse)
        expect(yield* Effect.flip(muse.client.Undo({ entry }))).toMatchObject({
          reason: "The Library has this track as Library/x.aiff.",
        })
        expect(files(muse)).toEqual(before)
      }),
    ),
  )

  it.effect("an un-processed track stays in the Inbox although the Library has another copy", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Library/one.mp3")
        yield* put(muse, "Library/two.mp3")
        yield* muse.open
        yield* libraryRead(muse)
        yield* muse.client.Unprocess({ path: "Library/one.mp3" })
        yield* staysSo(muse, ["Inbox/Other/one.mp3", "Library/two.mp3"])
      }),
    ),
  )
})

describe("Cold storage", () => {
  it.effect("says why each file is there, and follows Finder", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Cold storage/Duplicates/a.mp3", { freq: 300, title: "A" })
        yield* put(muse, "Cold storage/Replaced/deep/b.mp3", { freq: 340, title: "B" })
        yield* put(muse, "Cold storage/c.mp3", { freq: 380, title: "C" })
        muse.place("Cold storage/broken.mp3", "not audio")
        muse.place("Cold storage/notes.txt", "x")
        yield* muse.open
        const all = yield* coldWhen(muse, (paths) => paths.length === 4)
        yield* muse.pass(3_000)
        expect((yield* muse.coldStorage).map(({ path, reason, title, read }) => [path, reason, title, read])).toEqual([
          ["Cold storage/Duplicates/a.mp3", "duplicate", "A", true],
          ["Cold storage/Replaced/deep/b.mp3", "replaced", "B", true],
          ["Cold storage/broken.mp3", null, null, true],
          ["Cold storage/c.mp3", null, "C", true],
        ])
        expect(all).toHaveLength(4)
        muse.remove("Cold storage/Replaced")
        expect((yield* coldWhen(muse, (paths) => paths.length === 3)).map(({ path }) => path)).not.toContain(
          "Cold storage/Replaced/deep/b.mp3",
        )
      }),
    ),
  )

  it.effect("lists a file before it has been read", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Cold storage/Duplicates/a.mp3")
        yield* muse.breathe(50)
        yield* muse.pass(600)
        expect(yield* muse.coldStorage).toMatchObject([{ read: false, title: null, reason: "duplicate" }])
      }),
    ),
  )

  it.effect("restores a Duplicate to its Source’s folder, and Muse leaves it there", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/Downtify/x.mp3")
        const cold = "Cold storage/Duplicates/x.mp3"
        yield* filesBecome(muse, [KEEPER, cold])
        const moved = yield* muse.client.Restore({ path: cold })
        expect(moved.path).toBe("Inbox/Downtify/x.mp3")
        expect((yield* seen(muse, moved.path)).source).toBe("Downtify")
        yield* staysSo(muse, [moved.path, KEEPER])
        expect(yield* muse.coldStorage).toEqual([])
        yield* muse.restart
        yield* seen(muse, moved.path)
        yield* staysSo(muse, [moved.path, KEEPER])
        expect(yield* muse.client.Undo({ entry: moved.entry })).toMatchObject({ action: "restore", state: "undone" })
        yield* staysSo(muse, [cold, KEEPER])
      }),
    ),
  )

  it.effect("a restored old Keeper can be approved again, and swaps back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.aiff")
        yield* filesBecome(muse, [BETTER, "Cold storage/Replaced/Noor Hask - Oxbow.mp3"])
        const { path } = yield* muse.client.Restore({ path: "Cold storage/Replaced/Noor Hask - Oxbow.mp3" })
        yield* seen(muse, path, (t) => t.keeper !== null)
        yield* muse.client.Approve({ path })
        yield* staysSo(muse, [KEEPER, "Cold storage/Replaced/Noor Hask - Oxbow.aiff"])
      }),
    ),
  )

  it.effect.each([
    "Cold storage/gone.mp3",
    "Cold storage",
    "Cold storage/../Library/x.mp3",
    "Library/x.mp3",
    "Inbox/WIP/x.mp3",
    "Cold storage/notes.txt",
    "Cold storage/.hidden.mp3",
    "Cold storage/Duplicates",
  ])("won’t restore %s", (path) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* put(muse, "Library/x.mp3")
        muse.place("Cold storage/notes.txt", "x")
        muse.place("Cold storage/.hidden.mp3", { freq: 300 })
        mkdirSync(muse.abs("Cold storage/Duplicates"))
        yield* muse.open
        yield* libraryRead(muse)
        const before = files(muse)
        expect(yield* Effect.flip(muse.client.Restore({ path }))).toMatchObject({
          _tag: "NotReady",
          reason: "That track isn’t in Cold storage.",
        })
        expect(files(muse)).toEqual(before)
      }),
    ),
  )
})

describe("on a reader", () => {
  const snapshot = (muse: Harness) =>
    readdirSync(muse.vault, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith("cache.sqlite"))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path, readFileSync(path).toString("base64")])

  it.effect("nothing moves, though it sees every Keeper, until it takes over", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.stop
        const at = new Date(0).toISOString()
        const lock = { term: 9, id: "other", name: "Laptop", session: "1", claimed: at, checkedIn: at, released: false }
        muse.place(".muse/writer.yaml", stringify(lock))
        yield* put(muse, KEEPER)
        yield* put(muse, "Inbox/WIP/same.mp3")
        yield* put(muse, "Inbox/WIP/better.aiff")
        yield* put(muse, "Cold storage/Duplicates/c.mp3")
        const before = snapshot(muse)
        yield* muse.restart
        expect((yield* muse.writer)!.role).toBe("reader")
        yield* seen(muse, "Inbox/WIP/better.aiff", (t) => t.keeper?.path === KEEPER)
        for (let n = 0; n < 10; n++) yield* muse.pass(1_000)
        expect(yield* muse.coldStorage).toHaveLength(1)
        expect((yield* Effect.flip(muse.client.Restore({ path: "Cold storage/Duplicates/c.mp3" })))._tag).toBe(
          "NotWriter",
        )
        expect(snapshot(muse)).toEqual(before)

        yield* muse.pass(400_000)
        yield* muse.client.TakeOver()
        yield* filesBecome(muse, [
          BETTER,
          "Cold storage/Duplicates/c.mp3",
          "Cold storage/Duplicates/same.mp3",
          "Cold storage/Replaced/Noor Hask - Oxbow.mp3",
        ])
      }),
    ),
  )
})

describe("after a crash", () => {
  const SAME = "Inbox/WIP/x.mp3"
  const REPLACED = "Cold storage/Replaced/Noor Hask - Oxbow.mp3"

  const start = (muse: Harness, keeper: string, arrival: string) =>
    Effect.gen(function* () {
      yield* withKeeper(muse, keeper, { cover: 2000 })
      yield* put(muse, arrival, { cover: 2000 })
    })

  const left = (muse: Harness, arrival: string) =>
    Effect.gen(function* () {
      yield* filesBecome(muse, ["Cold storage/Duplicates/x.mp3", KEEPER])
      yield* muse.client.Undo({ entry: null })
      yield* seen(muse, arrival)
    })

  type Case = {
    readonly name: string
    readonly keeper: string
    readonly arrival: string
    /** Runs before the crash is set up. */
    readonly before: (muse: Harness) => Effect.Effect<unknown, unknown>
    /** Null when Muse acts on its own. */
    readonly act: ((muse: Harness) => Effect.Effect<unknown, unknown>) | null
    readonly after: readonly string[]
  }

  const cases: readonly Case[] = [
    {
      name: "a Duplicate",
      keeper: KEEPER,
      arrival: SAME,
      before: () => Effect.void,
      act: null,
      after: [KEEPER, "Cold storage/Duplicates/x.mp3"],
    },
    {
      name: "a swap",
      keeper: KEEPER,
      arrival: "Inbox/WIP/x.aiff",
      before: () => Effect.void,
      act: null,
      after: [BETTER, REPLACED],
    },
    {
      name: "undoing a swap",
      keeper: KEEPER,
      arrival: "Inbox/WIP/x.aiff",
      before: (muse) => filesBecome(muse, [BETTER, REPLACED]),
      act: (muse) => muse.client.Undo({ entry: null }),
      after: ["Inbox/WIP/x.aiff", KEEPER],
    },
    {
      name: "approving a byte-for-byte copy under the Keeper’s own name",
      keeper: KEEPER,
      arrival: SAME,
      before: (muse) => left(muse, SAME),
      act: (muse) => muse.client.Approve({ path: SAME }),
      after: [KEEPER, REPLACED],
    },
    {
      name: "undoing that",
      keeper: KEEPER,
      arrival: SAME,
      before: (muse) => Effect.andThen(left(muse, SAME), muse.client.Approve({ path: SAME })),
      act: (muse) => muse.client.Undo({ entry: null }),
      after: [SAME, KEEPER],
    },
    {
      name: "restoring",
      keeper: KEEPER,
      arrival: SAME,
      before: (muse) => filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"]),
      act: (muse) => muse.client.Restore({ path: "Cold storage/Duplicates/x.mp3" }),
      after: [SAME, KEEPER],
    },
  ]

  it.effect("with the old Keeper halfway out of a name its copy is to get, both are back where they were", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* start(muse, KEEPER, SAME)
        yield* left(muse, SAME)
        // With a cover that needs no rewriting, the two files stay equal byte for byte.
        yield* put(muse, SAME)
        yield* muse.pass(3_000)
        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(muse.client.Approve({ path: SAME }))
        while (!muse.hasCrashed()) yield* muse.breathe()
        yield* muse.breathe(50)
        mkdirSync(dirname(muse.abs(REPLACED)), { recursive: true })
        linkSync(muse.abs(KEEPER), muse.abs(REPLACED))
        yield* muse.recover
        yield* staysSo(muse, [SAME, KEEPER])
        expect((yield* muse.history)[0]).toMatchObject({ action: "approve", state: "failed" })
      }),
    ),
  )

  it.effect.each(cases)(
    "at any point during $name, both files are whole and it ends one way or the other",
    ({ keeper, arrival, before, act, after }) =>
      Effect.gen(function* () {
        let crashes = 0
        for (let writes = 0; ; writes++) {
          const finished = yield* withHarness((muse) =>
            Effect.gen(function* () {
              if (act) yield* start(muse, keeper, arrival)
              else yield* withKeeper(muse, keeper, { cover: 2000 })
              yield* before(muse)
              yield* muse.breathe(30)
              const untouched = act ? files(muse) : [...files(muse), arrival].sort()

              muse.crashAfterWrites(writes)
              let finished = false
              const isDone = () => JSON.stringify(files(muse)) === JSON.stringify([...after].sort())
              if (act) {
                yield* act(muse).pipe(
                  Effect.tap(() => Effect.sync(() => (finished = true))),
                  Effect.forkDetach,
                )
                while (!finished && !muse.hasCrashed()) yield* muse.breathe(5)
              } else {
                yield* put(muse, arrival, { cover: 2000 })
                for (let turn = 0; turn < 200 && !muse.hasCrashed(); turn++) {
                  yield* muse.pass(500)
                  // Past the last write there is: nothing left to crash on.
                  if (isDone() && turn > 30) break
                }
                finished = !muse.hasCrashed()
              }
              yield* muse.breathe(30)
              yield* muse.recover
              yield* muse.breathe(30)

              // Right after recovery it has happened, or it hasn't. Nothing in between.
              const now = files(muse)
              if (!isDone()) expect(now, `after ${writes} writes`).toEqual(untouched)
              const history = yield* muse.history
              expect(history.every(({ state }) => state !== "failed" || !isDone())).toBe(true)

              // Left to itself, Muse ends where it was going, or stays put after a user's own action.
              if (!act) yield* filesBecome(muse, after)
              else yield* staysSo(muse, now)
              expect(files(muse)).toHaveLength(2)
              for (const path of files(muse)) {
                expect((yield* muse.engine.probe(muse.abs(path))).pcmSha256).toBeTruthy()
              }
              if (act && !isDone()) {
                yield* act(muse)
                expect(files(muse), `again after ${writes} writes`).toEqual([...after].sort())
              }
              return finished
            }),
          )
          if (finished) break
          crashes += 1
        }
        expect(crashes).toBeGreaterThanOrEqual(3)
      }),
    120_000,
  )
})

describe("no recording is ever lost", () => {
  it.effect(
    "whatever is done, every file is still in the vault and the Library has one of each",
    () =>
      withHarness((muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* libraryRead(muse)
          let seed = 11
          const pick = (below: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 65536) % below
          const formats = ["mp3", "aiff", "wav"]
          let added = 0
          for (let turn = 0; turn < 60; turn++) {
            if (turn % 4 === 0) {
              const work = pick(3)
              const format = formats[pick(3)]!
              yield* put(muse, `Inbox/WIP/${added++}.${format}`, { freq: 300 + 60 * work, title: `T${work}` })
            }
            const there = files(muse)
            const path = there[pick(there.length)]!
            const entries = yield* muse.history
            const entry = entries[pick(Math.max(1, entries.length))]?.id ?? null
            const commands: readonly Effect.Effect<unknown, unknown>[] = [
              muse.client.Approve({ path }),
              muse.client.Unprocess({ path }),
              muse.client.Restore({ path }),
              muse.client.Undo({ entry: null }),
              muse.client.Undo({ entry }),
              muse.pass(3_000),
            ]
            yield* Effect.ignore(commands[pick(commands.length)]!)
            if (turn % 3 === 0) yield* muse.pass(1_000)
            expect(files(muse), `turn ${turn}`).toHaveLength(added)
            const works = muse.list("Library").map((name) => name.replace(/\.\w+$/, ""))
            expect(new Set(works).size, `turn ${turn}: ${works.join()}`).toBe(works.length)
          }
        }),
      ),
    60_000,
  )
})
