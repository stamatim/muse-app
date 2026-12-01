import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import type { InboxState } from "@muse/contract"
import { parse, stringify } from "yaml"

import { REKORDBOX_MILLIS } from "../rekordbox.ts"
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

/** What Syncthing brought from the other Mac. */
const mini = (muse: Harness, paths: readonly string[], state = "read", file = MINI) =>
  muse.place(`.muse/rekordbox/${file}.yaml`, stringify({ machine: "Mini", state, paths }))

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
            rekordbox: { state: "imported", machines: ["Studio"], unreadable: [], paths: [KEEPER] },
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
        mini(muse, ["Library/Other.mp3"], "read", "Third")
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
          reason: "rekordbox has this track’s Keeper on Studio.",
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
        expect(yield* muse.client.ResolveCard({ path: ARRIVAL, choice: "swap" })).toMatchObject({ path: BETTER })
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
        expect(yield* muse.client.ResolveCard({ path: ARRIVAL, choice: "keep" })).toMatchObject({ path: kept })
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
          reason: "rekordbox has this track’s Keeper on Studio. Undo it in History if you’re sure.",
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
        yield* asks(muse)
        muse.remove(KEEPER)
        yield* seen(muse, ARRIVAL, (t) => t.keeper === null)
        for (const choice of ["swap", "keep"] as const) {
          expect(yield* Effect.flip(muse.client.ResolveCard({ path: ARRIVAL, choice }))).toMatchObject({
            _tag: "NotReady",
          })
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
          keeper: { rekordbox: { state: "unknown", machines: [], unreadable: ["Studio"], paths: [] } },
        })
        yield* staysSo(muse, [KEEPER, ARRIVAL])
        expect(yield* Effect.flip(muse.client.Approve({ path: ARRIVAL }))).toMatchObject({
          reason: "Muse can’t tell whether rekordbox has this track’s Keeper.",
        })
        yield* muse.client.ResolveCard({ path: ARRIVAL, choice: "swap" })
        yield* filesBecome(muse, [BETTER, REPLACED])
      }),
    ),
  )

  it.effect.each([
    { name: "on another Mac", text: stringify({ machine: "Mini", state: "unreadable", paths: [] }) },
    { name: "because the other Mac’s file is damaged", text: "machine: [" },
    { name: "because the other Mac’s file is empty", text: "" },
    { name: "because the other Mac’s file says something new", text: "machine: Mini\nstate: encrypted\npaths: []" },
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
        expect(Object.values(statusFiles(muse))).toEqual([{ machine: "Studio", state: "unreadable", paths: [KEEPER] }])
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
          reason: "Muse is still checking whether rekordbox has this track’s Keeper.",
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
        expect(Object.values(all)).toEqual([{ machine: "Studio", state: "read", paths: [KEEPER] }])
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
        expect(statusFiles(muse)[name!]).toEqual({ machine: "Studio", state: "read", paths: [] })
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
        expect(Object.values(statusFiles(muse))).toEqual([{ machine: "Studio", state: "read", paths: [] }])
      }),
    ),
  )

  it.effect("a Syncthing conflict copy or half-synced file is nobody’s status", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        mini(muse, [KEEPER], "read", `${MINI}.sync-conflict-20261130-120000-ABCDEFG`)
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
        mini(muse, [])
        yield* withKeeper(muse)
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
        expect(yield* Effect.flip(other.client.ResolveCard({ path: ARRIVAL, choice: "swap" }))).toMatchObject({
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
      mini(muse, [KEEPER])
      muse.setRekordbox([])
      yield* put(muse, "Library/A - B.mp3", { freq: 900, title: "B" })
      yield* withKeeper(muse)
      yield* libraryWhen(muse, KEEPER, "imported")
      expect(yield* muse.library).toMatchObject([
        { path: "Library/A - B.mp3", title: "B", rekordbox: { state: "clear", machines: [] } },
        { path: KEEPER, title: "Oxbow", artist: "Noor Hask", format: "mp3", rekordbox: { machines: ["Mini"] } },
      ])
    }),
  ),
)
