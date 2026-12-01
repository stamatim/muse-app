import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { Database } from "bun:sqlite"
import { mkdirSync, readFileSync, symlinkSync, utimesSync } from "node:fs"
import { join } from "node:path"
import type { InboxState } from "@muse/contract"
import { parse, stringify } from "yaml"

import { CHECK_IN_MILLIS, REKORDBOX_MILLIS } from "../rekordbox.ts"
import { type Harness, withHarness } from "./harness.ts"
import { BETTER, files, filesBecome, KEEPER, libraryRead, put, seen, staysSo, until, withKeeper } from "./keepers.ts"

const ARRIVAL = "Inbox/WIP/better.aiff"
const REPLACED = "Cold storage/Replaced/Noor Hask - Oxbow.mp3"

type Track = InboxState["tracks"][number]

const statusFiles = (muse: Harness): Record<string, any> =>
  muse.exists(".muse/rekordbox")
    ? Object.fromEntries(
        muse.list(".muse/rekordbox").map((name) => [name, parse(muse.read(`.muse/rekordbox/${name}`))]),
      )
    : {}

const MINI = "Mini-00000000-0000-4000-8000-000000000001"

/** What Syncthing brought from the other Mac, which read its database `at` then. */
const mini = (
  muse: Harness,
  paths: readonly string[],
  { file = MINI, at = 1e12 }: { readonly file?: string; readonly at?: number } = {},
) => {
  const checkedIn = new Date(at).toISOString()
  muse.place(`.muse/rekordbox/${file}.yaml`, stringify({ machine: "Mini", state: "read", checkedIn, paths }))
}

/** Answers a card as the page would: with the Keeper it shows. */
const answer = (muse: Harness, choice: "swap" | "keep", path = ARRIVAL) =>
  Effect.gen(function* () {
    const track = (yield* muse.currentInbox).tracks.find((t) => t.path === path)!
    return yield* muse.client.ResolveCard({ path, choice, keeper: track.keeper! })
  })

const macs = (muse: Harness) =>
  Effect.map(muse.client.WatchRekordboxMacs().pipe(Stream.take(1), Stream.runCollect), ([first]) => first ?? [])

const asks = (muse: Harness, path = ARRIVAL) => seen(muse, path, (track) => track.swap !== null)

const libraryWhen = (muse: Harness, path: string, state: string) =>
  until(
    muse,
    `${path} is ${state}`,
    Effect.map(muse.library, (tracks) => tracks.some((t) => t.path === path && t.rekordbox.state === state)),
  ).pipe(
    Effect.andThen(muse.library),
    Effect.map((tracks) => tracks.find((t) => t.path === path)!.rekordbox),
  )

/** Muse has read what the Mini shared. */
const listed = (muse: Harness) =>
  until(
    muse,
    "the Mini is listed",
    Effect.map(macs(muse), (found) => found.some(({ name }) => name === "Mini")),
  )

describe("a better file for a Keeper that is in rekordbox", () => {
  it.effect("is an Upgrade available card, and nothing is swapped", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect(yield* asks(muse)).toMatchObject({
          lane: "attention",
          missing: [],
          swap: "upgrade",
          keeper: {
            path: KEEPER,
            rekordbox: { state: "imported", machines: ["Studio"], unreadable: [], behind: [], paths: [KEEPER] },
          },
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect(yield* muse.history).toEqual([])
      }),
    ),
  )

  it.effect("on another Mac is one too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mini(muse, [KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect((yield* asks(muse)).keeper!.rekordbox).toMatchObject({ state: "imported", machines: ["Mini"] })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("names every Mac that has it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        mini(muse, [KEEPER])
        mini(muse, ["Library/Other.mp3"], { file: "Third" })
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect((yield* asks(muse)).keeper!.rekordbox.machines).toEqual(["Mini", "Studio"])
      }),
    ),
  )

  it.effect("stays on its Missing field card until it is Ready", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        // The fake native module keys covers by audio, so the Keeper has none either.
        yield* withKeeper(muse, KEEPER, { cover: null })
        yield* put(muse, ARRIVAL, { cover: null })
        const track = yield* seen(muse, ARRIVAL, (t) => t.keeper?.rekordbox.state === "imported")
        expect(track).toMatchObject({ swap: null, lane: "attention", missing: [{ field: "Cover" }] })
      }),
    ),
  )

  it.effect("can’t be approved as if it were Ready", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        expect(yield* Effect.flip(muse.client.Approve({ path: ARRIVAL }))).toMatchObject({
          _tag: "NotReady",
          reason: "rekordbox has this track on Studio.",
        })
        expect(files(muse)).toEqual([ARRIVAL, KEEPER].sort())
      }),
    ),
  )

  it.effect("is swapped when the user says so, and that can be undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        expect(yield* answer(muse, "swap")).toMatchObject({ path: BETTER })
        yield* filesBecome(muse, [BETTER, REPLACED])
        expect((yield* muse.history)[0]).toMatchObject({ action: "approve", replaced: KEEPER, undoable: true })
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect((yield* asks(muse)).swap).toBe("upgrade")
      }),
    ),
  )

  it.effect("goes to Cold storage when the user keeps what there is, and that can be undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        const kept = "Cold storage/Duplicates/better.aiff"
        expect(yield* answer(muse, "keep")).toMatchObject({ path: kept })
        yield* filesBecome(muse, [KEEPER, kept])
        expect(yield* muse.history).toMatchObject([{ action: "keep", from: ARRIVAL, to: kept, undoable: true }])
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect((yield* asks(muse)).swap).toBe("upgrade")
      }),
    ),
  )

  it.effect("once it took the Keeper’s place and is in rekordbox itself, leaves only by name", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        yield* put(muse, ARRIVAL)
        yield* filesBecome(muse, [BETTER, REPLACED])
        muse.setRekordbox([BETTER])
        expect(yield* Effect.flip(muse.client.Undo({ entry: null }))).toMatchObject({
          _tag: "NotReady",
          reason: "rekordbox has this track on Studio. Undo it in History if you’re sure.",
        })
        expect(files(muse)).toEqual([REPLACED, BETTER].sort())
        const [swap] = yield* muse.history
        yield* muse.client.Undo({ entry: swap!.id })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("of which a second copy arrives leaves one card", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        yield* put(muse, "Inbox/WIP/again.aiff")
        yield* until(
          muse,
          "one of the two is in Cold storage",
          Effect.sync(() => files(muse).some((path) => path.startsWith("Cold storage/Duplicates/"))),
        )
        expect(files(muse).filter((path) => path.startsWith("Inbox/"))).toHaveLength(1)
        expect(files(muse)).toContain(KEEPER)
      }),
    ),
  )

  it.effect("imported a moment ago, before the next look, is noticed", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        muse.setRekordbox([KEEPER])
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("is swapped on its own once rekordbox no longer has the Keeper", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        muse.setRekordbox([])
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect("asks about every Library file of the Work", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const other = "Library/zz by hand.mp3"
        muse.setRekordbox([other])
        yield* put(muse, other)
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect((yield* asks(muse)).keeper).toMatchObject({ path: KEEPER, rekordbox: { paths: [other] } })
        yield* staysSo(muse, [KEEPER, other, ARRIVAL])
      }),
    ),
  )
})

describe("other files of a Work that is in rekordbox", () => {
  it.effect("a Duplicate still goes to Cold storage on its own", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
      }),
    ),
  )

  it.effect("a restored Duplicate asks before it takes the Keeper’s place", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/x.mp3")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/x.mp3"])
        const { path } = yield* muse.client.Restore({ path: "Cold storage/Duplicates/x.mp3" })
        expect(yield* asks(muse, path)).toMatchObject({ lane: "attention", swap: "replace" })
        expect(yield* Effect.flip(muse.client.Approve({ path }))).toMatchObject({ _tag: "NotReady" })
      }),
    ),
  )

  it.effect("an unrelated track is Ready as ever", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox("unreadable")
        yield* withKeeper(muse)
        yield* put(muse, "Inbox/WIP/new.mp3", { freq: 900, title: "New" })
        expect(yield* seen(muse, "Inbox/WIP/new.mp3", (t) => t.lane === "ready")).toMatchObject({ swap: null })
        yield* muse.client.Approve({ path: "Inbox/WIP/new.mp3" })
      }),
    ),
  )

  it.effect("the card can’t be answered once the Keeper is gone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        const { keeper } = yield* asks(muse)
        muse.remove(KEEPER)
        yield* seen(muse, ARRIVAL, (t) => t.keeper === null)
        for (const choice of ["swap", "keep"] as const) {
          expect(yield* Effect.flip(muse.client.ResolveCard({ path: ARRIVAL, choice, keeper: keeper! }))).toMatchObject(
            {
              _tag: "NotReady",
            },
          )
        }
        expect(files(muse)).toEqual([ARRIVAL])
      }),
    ),
  )
})

describe("when status can’t be read", () => {
  const unknown = (track: Track) => track.keeper?.rekordbox.state === "unknown"

  it.effect("the swap waits for the user", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox("unreadable")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect(yield* seen(muse, ARRIVAL, unknown)).toMatchObject({
          lane: "attention",
          swap: "upgrade",
          keeper: { rekordbox: { state: "unknown", machines: [], unreadable: ["Studio"], behind: [], paths: [] } },
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect(yield* Effect.flip(muse.client.Approve({ path: ARRIVAL }))).toMatchObject({
          reason: "Muse can’t tell whether rekordbox has this track.",
        })
        yield* answer(muse, "swap")
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect.each([
    { name: "on another Mac", text: stringify({ machine: "Mini", state: "unreadable", checkedIn: null, paths: [] }) },
    { name: "because the other Mac’s file is damaged", text: "machine: [" },
    { name: "because the other Mac’s file is empty", text: "" },
    {
      name: "because the other Mac’s file says something new",
      text: "machine: Mini\nstate: encrypted\ncheckedIn: null\npaths: []",
    },
  ])("also $name", ({ text }) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        muse.place(`.muse/rekordbox/${MINI}.yaml`, text)
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect((yield* seen(muse, ARRIVAL, unknown)).keeper!.rekordbox.unreadable).toEqual(["Mini"])
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("what another Mac said before its file was damaged still counts", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mini(muse, [KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        muse.place(`.muse/rekordbox/${MINI}.yaml`, "machine: [")
        yield* until(
          muse,
          "noticed",
          Effect.map(muse.library, ([track]) => track!.rekordbox.unreadable.length === 1),
        )
        expect(yield* libraryWhen(muse, KEEPER, "imported")).toMatchObject({ machines: ["Mini"] })
      }),
    ),
  )

  it.effect("because the folder itself can’t be read", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place(".muse/rekordbox", "not a folder")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* seen(muse, ARRIVAL, unknown)
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("what was read before still counts, even after a restart", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        muse.setRekordbox("unreadable")
        yield* until(
          muse,
          "unreadable",
          Effect.sync(() => Object.values(statusFiles(muse))[0]?.state === "unreadable"),
        )
        yield* muse.restart
        expect(yield* libraryWhen(muse, KEEPER, "imported")).toMatchObject({
          machines: ["Studio"],
          unreadable: ["Studio"],
        })
        expect(Object.values(statusFiles(muse))).toEqual([
          { machine: "Studio", state: "unreadable", checkedIn: expect.any(String), paths: [KEEPER] },
        ])
      }),
    ),
  )

  it.effect("nothing is swapped before the first look is over", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox("stuck")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        expect(yield* seen(muse, ARRIVAL, (t) => t.keeper !== null)).toMatchObject({
          lane: "ready",
          swap: null,
          keeper: { rekordbox: { state: "checking" } },
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect(yield* Effect.flip(muse.client.Approve({ path: ARRIVAL }))).toMatchObject({
          reason: "Muse is still checking whether rekordbox has this track.",
        })
      }),
    ),
  )

  it.effect("a Mac without rekordbox stands in nobody’s way", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        expect(yield* libraryWhen(muse, KEEPER, "clear")).toMatchObject({ unreadable: [] })
        yield* put(muse, ARRIVAL)
        yield* filesBecome(muse, [BETTER, REPLACED])
        expect(statusFiles(muse)).toEqual({})
      }),
    ),
  )
})

describe("the status file", () => {
  it.effect("holds what this Mac has in the vault, relative to it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER, "/Users/dj/Music/elsewhere.mp3", `${muse.vault} 2/Library/x.mp3`])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        const all = statusFiles(muse)
        expect(Object.values(all)).toEqual([
          { machine: "Studio", state: "read", checkedIn: expect.any(String), paths: [KEEPER] },
        ])
        const { machine } = JSON.parse(readFileSync(join(muse.root, "machine.json"), "utf8"))
        expect(Object.keys(all)).toEqual([`Studio-${machine}.yaml`])
        expect(JSON.stringify(all)).not.toContain(muse.root)
      }),
    ),
  )

  it.effect("is written only when something changed, and follows rekordbox", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        const [name] = muse.list(".muse/rekordbox")
        // Would be gone after another write.
        muse.place(`.muse/rekordbox/${name}`, `${muse.read(`.muse/rekordbox/${name}`)}# mark\n`)
        for (let n = 0; n < 4; n++) yield* muse.pass(REKORDBOX_MILLIS)
        expect(muse.read(`.muse/rekordbox/${name}`)).toContain("# mark")
        muse.setRekordbox([])
        yield* libraryWhen(muse, KEEPER, "clear")
        expect(statusFiles(muse)[name!]).toEqual({
          machine: "Studio",
          state: "read",
          checkedIn: expect.any(String),
          paths: [],
        })
      }),
    ),
  )

  it.effect("is written again after it was deleted", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        muse.remove(".muse/rekordbox")
        yield* until(
          muse,
          "written again",
          Effect.sync(() => Object.keys(statusFiles(muse)).length === 1),
        )
      }),
    ),
  )

  it.effect("is emptied once rekordbox is gone from this Mac", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        muse.setRekordbox("absent")
        yield* libraryWhen(muse, KEEPER, "clear")
        expect(Object.values(statusFiles(muse))).toEqual([
          { machine: "Studio", state: "read", checkedIn: expect.any(String), paths: [] },
        ])
      }),
    ),
  )

  it.effect("a Syncthing conflict copy or half-synced file is nobody’s status", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mini(muse, [KEEPER], { file: `${MINI}.sync-conflict-20261130-120000-ABCDEFG` })
        muse.place(".muse/rekordbox/.syncthing.Mini.yaml.tmp", "x")
        muse.place(".muse/rekordbox/.Mini.yaml", "x")
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
      }),
    ),
  )

  it.effect("of another Mac is followed as it changes, and forgotten when it is deleted", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        mini(muse, [])
        yield* listed(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        mini(muse, [KEEPER])
        expect((yield* libraryWhen(muse, KEEPER, "imported")).machines).toEqual(["Mini"])
        muse.remove(`.muse/rekordbox/${MINI}.yaml`)
        yield* libraryWhen(muse, KEEPER, "clear")
      }),
    ),
  )

  it.effect("isn’t written into a vault that was unplugged", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        muse.setRekordbox([KEEPER])
        muse.remove(".")
        yield* muse.pass(REKORDBOX_MILLIS)
        yield* muse.pass(REKORDBOX_MILLIS)
        expect(muse.exists(".")).toBe(false)
      }),
    ),
  )
})

describe("a Mac that hasn’t checked in since the Keeper came", () => {
  const behind = (track: Track) => track.keeper?.rekordbox.behind.join() === "Mini"

  /** A vault whose Keeper the Mini hadn't seen yet. */
  const unseen = (muse: Harness) =>
    Effect.gen(function* () {
      muse.setRekordbox([])
      mini(muse, [], { at: 0 })
      yield* withKeeper(muse)
      yield* put(muse, ARRIVAL)
      return yield* seen(muse, ARRIVAL, behind)
    })

  it.effect("may have imported it, so the swap waits", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* unseen(muse)).toMatchObject({
          swap: "upgrade",
          lane: "attention",
          keeper: { rekordbox: { state: "unknown", machines: [], unreadable: [], behind: ["Mini"] } },
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect(yield* Effect.flip(muse.client.Approve({ path: ARRIVAL }))).toMatchObject({ _tag: "NotReady" })
      }),
    ),
  )

  it.effect("until it checks in without it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* unseen(muse)
        mini(muse, [])
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect("or with it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* unseen(muse)
        mini(muse, [KEEPER])
        yield* seen(muse, ARRIVAL, (t) => t.keeper?.rekordbox.state === "imported")
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )

  it.effect("which a restart doesn’t forget, and a lost cache only makes safer", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        yield* muse.pass(60_000)
        mini(muse, [], { at: 30_000 })
        yield* listed(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        yield* muse.restart
        yield* libraryWhen(muse, KEEPER, "clear")
        yield* muse.stop
        for (const name of muse.list(".muse")) if (name.startsWith("cache.sqlite")) muse.remove(`.muse/${name}`)
        yield* muse.restart
        expect((yield* libraryWhen(muse, KEEPER, "unknown")).behind).toEqual(["Mini"])
      }),
    ),
  )

  it.effect("as does a cache from before Muse kept track", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        yield* muse.pass(60_000)
        mini(muse, [], { at: 30_000 })
        yield* listed(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        yield* muse.stop
        const cache = new Database(muse.abs(".muse/cache.sqlite"))
        cache.run("DROP TABLE since")
        cache.close()
        yield* muse.restart
        yield* libraryWhen(muse, KEEPER, "unknown")
      }),
    ),
  )

  it.effect("a file whose tags were edited is not", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        mini(muse, [], { at: 5_000 })
        yield* listed(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        utimesSync(muse.abs(KEEPER), 5, 5)
        muse.emit(KEEPER)
        for (let n = 0; n < 10; n++) yield* muse.pass(1_000)
        yield* libraryWhen(muse, KEEPER, "clear")
      }),
    ),
  )

  it.effect("a file that left the Library and came back is new again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* withKeeper(muse)
        mini(muse, [], { at: 5_000 })
        yield* listed(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        muse.move(KEEPER, "Elsewhere/x.mp3")
        yield* until(
          muse,
          "gone",
          Effect.map(muse.library, (tracks) => tracks.length === 0),
        )
        muse.move("Elsewhere/x.mp3", KEEPER)
        yield* libraryWhen(muse, KEEPER, "unknown")
      }),
    ),
  )

  it.effect("a clock that is ahead doesn’t vouch for what comes later", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        mini(muse, [], { at: 1e12 })
        yield* muse.open
        yield* libraryRead(muse)
        yield* muse.pass(REKORDBOX_MILLIS)
        yield* put(muse, KEEPER)
        yield* libraryWhen(muse, KEEPER, "unknown")
      }),
    ),
  )

  it.effect("doesn’t stop ⌘Z after an approval", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        mini(muse, [], { at: 0 })
        yield* muse.open
        yield* put(muse, "Inbox/WIP/new.mp3")
        yield* seen(muse, "Inbox/WIP/new.mp3", (t) => t.lane === "ready")
        yield* muse.client.Approve({ path: "Inbox/WIP/new.mp3" })
        yield* libraryWhen(muse, KEEPER, "unknown")
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, ["Inbox/WIP/new.mp3"])
      }),
    ),
  )
})

describe("checking in", () => {
  const checkedIn = (muse: Harness) => Date.parse(Object.values(statusFiles(muse))[0].checkedIn)

  it.effect("happens every ten minutes when nothing changes", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        const first = checkedIn(muse)
        for (let n = 0; n < 10; n++) yield* muse.pass(REKORDBOX_MILLIS)
        expect(checkedIn(muse)).toBe(first)
        for (let n = 0; n < 12; n++) yield* muse.pass(REKORDBOX_MILLIS)
        expect(checkedIn(muse) - first).toBeGreaterThanOrEqual(CHECK_IN_MILLIS)
      }),
    ),
  )

  it.effect("doesn’t count while the database can’t be read", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        yield* muse.pass(1_000)
        const first = checkedIn(muse)
        muse.setRekordbox("unreadable")
        for (let n = 0; n < 24; n++) yield* muse.pass(REKORDBOX_MILLIS)
        expect(Object.values(statusFiles(muse))[0].state).toBe("unreadable")
        // The last time it could be read, between two writes at most.
        expect(checkedIn(muse) - first).toBeLessThan(CHECK_IN_MILLIS)
      }),
    ),
  )
})

describe("a card that is out of date", () => {
  it.effect("swaps nothing when the Keeper’s files changed", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        const { keeper } = yield* asks(muse)
        const other = "Library/zz by hand.mp3"
        yield* put(muse, other)
        yield* seen(muse, ARRIVAL, (t) => t.keeper?.files.length === 2)
        expect(
          yield* Effect.flip(muse.client.ResolveCard({ path: ARRIVAL, choice: "swap", keeper: keeper! })),
        ).toMatchObject({ _tag: "NotReady", reason: expect.stringContaining("changed") })
        expect(files(muse)).toEqual([ARRIVAL, KEEPER, other].sort())
        yield* answer(muse, "swap")
        expect(files(muse)).toContain(BETTER)
      }),
    ),
  )

  it.effect("swaps nothing when a Mac imported it a moment ago, and then shows that", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox("unreadable")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        mini(muse, [KEEPER])
        expect(yield* Effect.flip(answer(muse, "swap"))).toMatchObject({ _tag: "NotReady" })
        expect(files(muse)).toEqual([ARRIVAL, KEEPER].sort())
        yield* seen(muse, ARRIVAL, (t) => t.keeper?.rekordbox.machines.join() === "Mini")
        yield* answer(muse, "swap")
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect("still keeps what there is", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox("unreadable")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        mini(muse, [KEEPER])
        yield* answer(muse, "keep")
        yield* filesBecome(muse, [KEEPER, "Cold storage/Duplicates/better.aiff"])
      }),
    ),
  )
})

describe("⌘Z", () => {
  it.effect.each([
    { name: "is in rekordbox", set: [KEEPER] as const, reason: "rekordbox has this track on Studio." },
    { name: "may be in rekordbox", set: "unreadable" as const, reason: "Muse can’t tell whether rekordbox has" },
  ])("doesn’t take an approved file that $name out of the Library, but History does", ({ set, reason }) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        yield* muse.open
        yield* put(muse, "Inbox/WIP/new.mp3")
        yield* seen(muse, "Inbox/WIP/new.mp3", (t) => t.lane === "ready")
        const { entry } = yield* muse.client.Approve({ path: "Inbox/WIP/new.mp3" })
        muse.setRekordbox(set)
        expect(yield* Effect.flip(muse.client.Undo({ entry: null }))).toMatchObject({
          _tag: "NotReady",
          reason: expect.stringContaining(reason),
        })
        expect(files(muse)).toEqual([KEEPER])
        yield* muse.client.Undo({ entry })
        yield* staysSo(muse, ["Inbox/WIP/new.mp3"])
      }),
    ),
  )

  it.effect("still puts an un-processed file back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* muse.client.Unprocess({ path: KEEPER })
        yield* muse.client.Undo({ entry: null })
        yield* staysSo(muse, [KEEPER])
      }),
    ),
  )
})

describe("the list of Macs", () => {
  it.effect("has every Mac that shares its status, this one too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        mini(muse, [], { at: 1_000 })
        muse.place(".muse/rekordbox/Old.yaml", "damaged: [")
        yield* until(
          muse,
          "three Macs",
          Effect.map(macs(muse), (found) => found.length === 3),
        )
        const found = yield* macs(muse)
        expect(found.find(({ thisMac }) => thisMac)).toMatchObject({ name: "Studio", lastCheckIn: null })
        expect(found.filter(({ thisMac }) => !thisMac).map(({ id, ...rest }) => [id, rest])).toEqual(
          expect.arrayContaining([
            [
              `${MINI}.yaml`,
              { name: "Mini", thisMac: false, isReadable: true, lastCheckIn: new Date(1_000).toISOString() },
            ],
            ["Old.yaml", { name: "Old", thisMac: false, isReadable: false, lastCheckIn: null }],
          ]),
        )
      }),
    ),
  )

  it.effect("leaves out this Mac when it has no rekordbox", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "clear")
        expect(yield* macs(muse)).toEqual([])
      }),
    ),
  )

  it.effect("loses one that is forgotten, and with it the question", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([])
        muse.place(".muse/rekordbox/Old.yaml", "damaged: [")
        yield* withKeeper(muse)
        yield* put(muse, ARRIVAL)
        yield* asks(muse)
        yield* muse.client.ForgetMac({ id: "Old.yaml" })
        expect(muse.exists(".muse/rekordbox/Old.yaml")).toBe(false)
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect("forgets only other Macs it lists, and nothing outside its folder", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
        const [own] = muse.list(".muse/rekordbox")
        for (const id of [own!, "../writer.yaml", "", "Nobody.yaml"]) {
          expect(yield* Effect.flip(muse.client.ForgetMac({ id }))).toMatchObject({ _tag: "NotReady" })
        }
        expect(muse.exists(".muse/writer.yaml")).toBe(true)
        expect(muse.list(".muse/rekordbox")).toEqual([own])
      }),
    ),
  )

  it.effect("is the same on a reader, which can’t forget", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mini(muse, [])
        yield* muse.open
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        expect(yield* Effect.flip(other.client.ForgetMac({ id: `${MINI}.yaml` }))).toMatchObject({
          _tag: "NotWriter",
        })
        expect(muse.exists(`.muse/rekordbox/${MINI}.yaml`)).toBe(true)
      }),
    ),
  )
})

describe("spelling", () => {
  const decomposed = "Library/Noor Hask - Über.mp3".normalize("NFD")

  it.effect.each([
    { name: "another case", spelled: KEEPER.toUpperCase() },
    { name: "decomposed characters", spelled: decomposed },
  ])("rekordbox may use $name", ({ spelled }) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const path = spelled === decomposed ? decomposed.normalize("NFC") : KEEPER
        muse.setRekordbox([spelled])
        yield* withKeeper(muse, path)
        expect((yield* libraryWhen(muse, path, "imported")).machines).toEqual(["Studio"])
      }),
    ),
  )

  it.effect("so may the disk", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([decomposed.normalize("NFC")])
        yield* withKeeper(muse, decomposed)
        // Some filesystems hand the name back as it was given, others decide themselves.
        const [name] = muse.list("Library")
        yield* libraryWhen(muse, `Library/${name}`, "imported")
      }),
    ),
  )

  it.effect("rekordbox may go through a link into the vault", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mkdirSync(muse.abs("Library"))
        symlinkSync(muse.abs("Library"), join(muse.root, "Music"))
        muse.setRekordbox([join(muse.root, "Music/Noor Hask - Oxbow.mp3")])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
      }),
    ),
  )

  it.effect("the Library may be a link itself", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const real = join(muse.root, "Real library")
        mkdirSync(real)
        symlinkSync(real, muse.abs("Library"))
        muse.setRekordbox([join(real, "Noor Hask - Oxbow.mp3")])
        yield* withKeeper(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
      }),
    ),
  )

  it.effect("the vault may be opened through a link", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const link = join(muse.root, "link")
        symlinkSync(muse.vault, link)
        muse.setRekordbox([KEEPER])
        yield* put(muse, KEEPER)
        yield* muse.client.OpenVault({ path: link })
        yield* libraryRead(muse)
        yield* libraryWhen(muse, KEEPER, "imported")
      }),
    ),
  )
})

describe("on a reader", () => {
  it.effect("this Mac’s status is still shared, and the Writer’s card names it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.setRekordbox([KEEPER])
        yield* withKeeper(muse)
        // Both runs see one rekordbox here, but each reports it under its own name.
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        expect((yield* other.writer)!.role).toBe("reader")
        yield* until(
          muse,
          "both report",
          Effect.sync(() => Object.keys(statusFiles(muse)).length === 2),
        )
        yield* put(muse, ARRIVAL)
        yield* seen(
          muse,
          ARRIVAL,
          (t) => t.swap === "upgrade" && t.keeper!.rekordbox.machines.join() === "Laptop,Studio",
        )
        const keeper = (yield* muse.currentInbox).tracks[0]!.keeper!
        expect(yield* Effect.flip(other.client.ResolveCard({ path: ARRIVAL, choice: "swap", keeper }))).toMatchObject({
          _tag: "NotWriter",
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
      }),
    ),
  )
})

it.effect("the Library lists each file and the Macs that have it", () =>
  withHarness((muse) =>
    Effect.gen(function* () {
      muse.setRekordbox([])
      yield* put(muse, "Library/A - B.mp3", { freq: 900, title: "B" })
      yield* withKeeper(muse)
      mini(muse, [KEEPER])
      yield* libraryWhen(muse, KEEPER, "imported")
      expect(yield* muse.library).toMatchObject([
        { path: "Library/A - B.mp3", title: "B", rekordbox: { state: "clear", machines: [] } },
        { path: KEEPER, title: "Oxbow", artist: "Noor Hask", format: "mp3", rekordbox: { machines: ["Mini"] } },
      ])
    }),
  ),
)
