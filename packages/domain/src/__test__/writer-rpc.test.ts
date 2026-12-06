import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parse, stringify } from "yaml"

import { FileMoveFailed } from "../errors.ts"
import { LAPSE_MILLIS, RESUME_MILLIS, STALE_MILLIS, TICK_MILLIS } from "../writer.ts"
import { type Harness, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const LOCK = ".muse/writer.yaml"
const SONG = "Inbox/WIP/song.aiff"
const IN_LIBRARY = "Library/Noor Hask - Oxbow.aiff"

type Lock = { term: number; id: string; name: string; session: string; claimed: string; released: boolean }

const lockOf = (muse: Harness): Lock => parse(muse.read(LOCK))

/** Another machine's lock, as Syncthing would bring it. */
const laptop = (muse: Harness, lock: object = {}) =>
  Effect.map(
    Effect.clockWith((clock) => clock.currentTimeMillis),
    (now) => {
      const at = new Date(now).toISOString()
      const base = { term: 1, id: "other", name: "Laptop", session: "1", claimed: at, checkedIn: at, released: false }
      muse.place(LOCK, stringify({ ...base, ...lock }))
    },
  )

const arrive = (muse: Harness, path = SONG) =>
  Effect.gen(function* () {
    muse.place(path, { freq: 440 })
    yield* muse.engine.writeTags(muse.abs(path), { title: "Oxbow", artist: "Noor Hask", hasCover: false })
    yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", 800, 800))
    muse.emit(path)
    yield* muse.inboxWhen((s) => s.tracks.some((t) => t.path === path && t.lane === "ready"))
  })

/** Lets time go by in steps, so every check-in happens. */
const awake = (muse: Harness, millis: number) =>
  Effect.gen(function* () {
    for (let passed = 0; passed < millis; passed += TICK_MILLIS) yield* muse.pass(TICK_MILLIS)
  })

const asleep = (muse: Harness, millis: number) => muse.sleep(millis)

const snapshot = (muse: Harness): Record<string, string> =>
  Object.fromEntries(
    readdirSync(muse.vault, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith("cache.sqlite"))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path, readFileSync(path).toString("base64")]),
  )

const refused = { _tag: "NotWriter" }

describe("one Writer at a time", () => {
  it.effect("the first machine is the Writer, and no one is before a vault is open", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* muse.writer).toBe(null)
        yield* muse.open
        expect(yield* muse.writer).toMatchObject({ role: "writer", holder: null, canTakeOver: false })
        expect(lockOf(muse)).toMatchObject({ term: 1, name: "Studio", released: false })
      }),
    ),
  )

  it.effect("a second one opens read-only and says who holds the lock and since when", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* awake(muse, 90_000)
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        const status = yield* other.writer
        expect(status).toMatchObject({
          role: "reader",
          holder: { name: "Studio", thisMachine: false },
          canTakeOver: false,
        })
        const checkedIn = Date.parse(status!.lastCheckIn!)
        expect(checkedIn).toBeGreaterThanOrEqual(60_000)
        yield* awake(muse, 90_000)
        expect(Date.parse((yield* other.writer)!.lastCheckIn!)).toBeGreaterThan(checkedIn)
        expect((yield* muse.writer)!.role).toBe("writer")
      }),
    ),
  )

  it.effect("every write command is refused on it, and it changes nothing at all", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        yield* muse.client.Approve({ path: SONG })
        yield* arrive(muse)
        yield* muse.stop
        yield* laptop(muse, { term: 5 })
        // New while this machine is a reader, so no Source is recorded for it yet.
        muse.place("Inbox/Beatport/new.wav", { freq: 900 })
        const before = snapshot(muse)
        yield* muse.restart
        yield* muse.inboxWhen((s) => s.tracks.filter((t) => t.state === "read").length === 2)

        const { client } = muse
        expect(yield* Effect.flip(client.Approve({ path: SONG }))).toMatchObject(refused)
        expect(yield* Effect.flip(client.Unprocess({ path: IN_LIBRARY }))).toMatchObject(refused)
        expect(yield* Effect.flip(client.Undo({ entry: null }))).toMatchObject(refused)
        const image = yield* picture("png", 900, 900)
        expect(yield* Effect.flip(client.SetCover({ path: SONG, image }))).toMatchObject(refused)
        yield* asleep(muse, 60_000)
        expect(snapshot(muse)).toEqual(before)
      }),
    ),
  )

  it.effect("creates no rooms and settles no Journal entry as a reader", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse)
        const entry = {
          id: "2026-01-01T00-00-00.000Z-00000000",
          at: "2026-01-01T00:00:00.000Z",
          action: "approve",
          state: "started",
          changes: [{ move: { from: SONG, to: IN_LIBRARY } }],
        }
        const file = `.muse/journal/${entry.id}.yaml`
        muse.place(file, stringify(entry))
        yield* muse.open
        expect(muse.list(".")).toEqual([".muse", ".stignore"])
        expect(parse(muse.read(file))).toEqual(entry)

        yield* awake(muse, STALE_MILLIS + TICK_MILLIS)
        yield* muse.client.TakeOver()
        expect(muse.exists("Inbox/WIP")).toBe(true)
        expect(parse(muse.read(file)).state).toBe("failed")
        expect((yield* muse.history)[0]).toMatchObject({ state: "failed" })
      }),
    ),
  )

  it.effect("a reader's History follows the Writer", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        const history = Effect.map(other.client.WatchHistory().pipe(Stream.take(1), Stream.runCollect), ([entries]) =>
          entries?.map(({ state }) => state),
        )
        expect(yield* history).toEqual([])
        yield* muse.client.Approve({ path: SONG })
        yield* asleep(muse, TICK_MILLIS)
        yield* muse.breathe(100)
        expect(yield* history).toEqual(["done"])
        yield* muse.client.Undo({ entry: null })
        yield* asleep(muse, TICK_MILLIS)
        yield* muse.breathe(100)
        expect(yield* history).toEqual(["undone"])
      }),
    ),
  )

  it.effect("two runs on one machine are not both the Writer", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const second = yield* muse.also("Studio", "machine.json")
        expect(yield* second.writer).toMatchObject({ role: "reader", holder: { name: "Studio", thisMachine: true } })
      }),
    ),
  )

  it.effect("a machine set up from another's backup is not mistaken for it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const { id } = lockOf(muse)
        yield* muse.stop
        yield* laptop(muse, { id, session: "gone" })
        yield* muse.restart
        expect(yield* muse.writer).toMatchObject({ role: "reader", holder: { name: "Laptop", thisMachine: false } })
      }),
    ),
  )
})

describe("letting go", () => {
  it.effect("quitting frees the lock for the next machine to open the vault", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.stop
        expect(lockOf(muse).released).toBe(true)
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        expect((yield* other.writer)!.role).toBe("writer")
        expect(lockOf(muse)).toMatchObject({ term: 2, name: "Laptop", released: false })
      }),
    ),
  )

  it.effect("a machine already reading is offered it at once, but does not just take it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        yield* muse.stop
        yield* awake(muse, TICK_MILLIS)
        expect(yield* other.writer).toEqual({
          role: "reader",
          resuming: false,
          holder: null,
          lastCheckIn: null,
          canTakeOver: true,
        })
        yield* other.client.TakeOver()
        expect((yield* other.writer)!.role).toBe("writer")
      }),
    ),
  )

  it.effect("opening a different vault lets go of this one", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.OpenVault({ path: muse.root })
        expect(lockOf(muse).released).toBe(true)
        expect((yield* muse.writer)!.role).toBe("writer")
      }),
    ),
  )

  it.effect("a reader that quits leaves the lock alone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse)
        const before = muse.read(LOCK)
        yield* muse.open
        yield* muse.stop
        expect(muse.read(LOCK)).toBe(before)
      }),
    ),
  )

  it.effect("waits for a change that has begun", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        let heldDuringMove: boolean | null = null
        muse.onMove((from) =>
          Effect.gen(function* () {
            if (!from.endsWith("song.aiff")) return
            yield* muse.breathe(200)
            heldDuringMove = !lockOf(muse).released
          }),
        )
        const approving = yield* Effect.forkChild(Effect.exit(muse.client.Approve({ path: SONG })))
        yield* muse.breathe(50)
        yield* muse.client.OpenVault({ path: muse.root })
        yield* Fiber.join(approving)
        expect(heldDuringMove).toBe(true)
        expect(lockOf(muse).released).toBe(true)
        expect(muse.exists(IN_LIBRARY)).toBe(true)
      }),
    ),
  )
})

describe("taking over", () => {
  it.effect("is refused while the Writer is checking in", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        yield* awake(muse, STALE_MILLIS + 60_000)
        expect((yield* other.writer)!.canTakeOver).toBe(false)
        const before = muse.read(LOCK)
        expect(yield* Effect.flip(other.client.TakeOver())).toMatchObject({ _tag: "WriterBusy", holder: "Studio" })
        expect(muse.read(LOCK)).toBe(before)
      }),
    ),
  )

  it.effect("works once the lock is stale, and the reader can then make changes", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse, { term: 7 })
        muse.place(SONG, { freq: 440 })
        yield* muse.open
        yield* awake(muse, STALE_MILLIS - TICK_MILLIS * 2)
        expect((yield* muse.writer)!.canTakeOver).toBe(false)
        yield* awake(muse, TICK_MILLIS * 3)
        expect(yield* muse.writer).toMatchObject({ role: "reader", holder: { name: "Laptop" }, canTakeOver: true })
        yield* muse.client.TakeOver()
        expect((yield* muse.writer)!.role).toBe("writer")
        expect(lockOf(muse)).toMatchObject({ term: 8, name: "Studio" })
        yield* arrive(muse)
        yield* muse.client.Approve({ path: SONG })
        expect(muse.exists(IN_LIBRARY)).toBe(true)
      }),
    ),
  )

  it.effect("is refused if the Writer came back at the last moment", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse)
        yield* muse.open
        yield* awake(muse, STALE_MILLIS + TICK_MILLIS)
        expect((yield* muse.writer)!.canTakeOver).toBe(true)
        yield* laptop(muse)
        expect(yield* Effect.flip(muse.client.TakeOver())).toMatchObject({ _tag: "WriterBusy" })
      }),
    ),
  )

  it.effect("is possible after a Writer whose clock is far ahead goes quiet", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse, { checkedIn: "2099-01-01T00:00:00.000Z" })
        yield* muse.open
        yield* awake(muse, STALE_MILLIS - TICK_MILLIS)
        expect((yield* muse.writer)!.canTakeOver).toBe(false)
        yield* awake(muse, TICK_MILLIS * 2)
        expect((yield* muse.writer)!.canTakeOver).toBe(true)
      }),
    ),
  )

  it.effect.each([
    ["garbage", "{{{"],
    ["empty", ""],
    ["a date that isn't one", "term: 1\nid: a\nname: b\nsession: c\nclaimed: d\ncheckedIn: never\nreleased: false\n"],
  ])("a damaged lock (%s) is not taken for a free one", ([, text]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place(LOCK, text)
        yield* muse.open
        expect(yield* muse.writer).toMatchObject({ role: "reader", holder: null, canTakeOver: false })
        yield* awake(muse, STALE_MILLIS + TICK_MILLIS)
        yield* muse.client.TakeOver()
        expect(lockOf(muse).name).toBe("Studio")
      }),
    ),
  )

  it.effect("says no when no vault is open", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* Effect.flip(muse.client.TakeOver())).toMatchObject({ _tag: "NotReady" })
      }),
    ),
  )
})

describe("being taken over from", () => {
  it.effect("is noticed before the next change, not after it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        yield* laptop(muse, { term: 2 })
        expect(yield* Effect.flip(muse.client.Approve({ path: SONG }))).toMatchObject(refused)
        expect(muse.exists(SONG)).toBe(true)
        yield* muse.breathe(50)
        expect(yield* muse.writer).toMatchObject({ role: "reader", holder: { name: "Laptop" } })
        expect(lockOf(muse).name).toBe("Laptop")
      }),
    ),
  )

  it.effect("applies to a change that was waiting its turn", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        muse.place("Library/Other.wav", { freq: 700 })
        muse.onMove((from) => (from.endsWith("song.aiff") ? muse.breathe(150) : Effect.void))
        const first = yield* Effect.forkChild(muse.client.Approve({ path: SONG }))
        yield* muse.breathe(40)
        const second = yield* Effect.forkChild(Effect.flip(muse.client.Unprocess({ path: "Library/Other.wav" })))
        yield* muse.breathe(20)
        yield* laptop(muse, { term: 2 })
        yield* Fiber.join(first)
        expect(yield* Fiber.join(second)).toMatchObject(refused)
        expect(muse.exists("Library/Other.wav")).toBe(true)
      }),
    ),
  )

  it.effect("both machines agree on the higher term, whichever file Syncthing kept", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.stop
        yield* muse.restart
        expect(lockOf(muse).term).toBe(2)
        yield* laptop(muse, { term: 1 })
        muse.place(".muse/writer.sync-conflict-20260101-000000-ABCDEFG.yaml", "x")
        yield* awake(muse, TICK_MILLIS)
        expect((yield* muse.writer)!.role).toBe("writer")
        expect(lockOf(muse)).toMatchObject({ term: 2, name: "Studio" })
        expect(muse.list(".muse").filter((name) => name.includes("sync-conflict"))).toEqual([])
      }),
    ),
  )

  it.effect.each([
    ["earlier", "1969-01-01T00:00:00.000Z", "reader"],
    ["later", "2099-01-01T00:00:00.000Z", "writer"],
  ] as const)("of two equal terms an %s claim leaves this machine as it should", ([, claimed, role]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* laptop(muse, { claimed })
        yield* awake(muse, TICK_MILLIS)
        expect((yield* muse.writer)!.role).toBe(role)
      }),
    ),
  )

  it.effect("a process id that another machine also uses is not this one", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* laptop(muse, { term: 2, session: lockOf(muse).session })
        yield* awake(muse, TICK_MILLIS)
        expect((yield* muse.writer)!.role).toBe("reader")
      }),
    ),
  )

  it.effect("a lock file that disappears is written again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.remove(LOCK)
        yield* awake(muse, TICK_MILLIS)
        expect(lockOf(muse)).toMatchObject({ term: 1, name: "Studio" })
        expect((yield* muse.writer)!.role).toBe("writer")
      }),
    ),
  )

  it.effect("a vault folder that disappears is not created again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.remove(".")
        yield* awake(muse, 90_000)
        expect(muse.exists(".")).toBe(false)
      }),
    ),
  )
})

describe("after sleep or a crash", () => {
  it.effect("a Mac that slept waits before it carries on", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        yield* asleep(muse, LAPSE_MILLIS + 60_000)
        expect(yield* muse.writer).toMatchObject({ role: "reader", resuming: true, canTakeOver: false })
        expect(yield* Effect.flip(muse.client.Approve({ path: SONG }))).toMatchObject(refused)
        expect(yield* Effect.flip(muse.client.TakeOver())).toMatchObject({ _tag: "WriterBusy" })
        yield* awake(muse, RESUME_MILLIS + TICK_MILLIS)
        expect(yield* muse.writer).toMatchObject({ role: "writer", resuming: false })
        yield* muse.inboxWhen((s) => s.tracks.some((t) => t.lane === "ready"))
        yield* muse.client.Approve({ path: SONG })
        expect(lockOf(muse).term).toBe(1)
      }),
    ),
  )

  it.effect("and stays a reader if a takeover arrives meanwhile", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* asleep(muse, LAPSE_MILLIS + 60_000)
        yield* laptop(muse, { term: 2 })
        yield* awake(muse, RESUME_MILLIS + TICK_MILLIS)
        expect(yield* muse.writer).toMatchObject({ role: "reader", resuming: false, holder: { name: "Laptop" } })
        expect(lockOf(muse).name).toBe("Laptop")
      }),
    ),
  )

  it.effect("the first command after waking is refused too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse)
        // No tick gets to run first, and none sees the clock partway through.
        yield* muse.sleep(LAPSE_MILLIS + 60_000, { settle: false })
        expect(yield* Effect.flip(muse.client.Approve({ path: SONG }))).toMatchObject(refused)
      }),
    ),
  )

  it.effect("a crash does not lock its own machine out", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.recover
        expect((yield* muse.writer)!.role).toBe("writer")
        expect(lockOf(muse).term).toBe(1)
      }),
    ),
  )

  it.effect("a crash long ago is treated like sleep", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const { id } = lockOf(muse)
        yield* muse.stop
        yield* laptop(muse, { id, name: "Studio", session: "gone" })
        yield* TestClock.adjust(LAPSE_MILLIS)
        yield* muse.restart
        expect(yield* muse.writer).toMatchObject({ role: "reader", resuming: true })
        yield* awake(muse, RESUME_MILLIS + TICK_MILLIS)
        expect((yield* muse.writer)!.role).toBe("writer")
      }),
    ),
  )
})

describe("Syncthing", () => {
  it.effect("is told to leave the cache alone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        expect(muse.read(".stignore").split("\n")).toContain("/.muse/cache.sqlite*")
        const once = muse.read(".stignore")
        yield* muse.restart
        expect(muse.read(".stignore")).toBe(once)
      }),
    ),
  )

  it.effect("keeps the user's own patterns, below Muse's, because the first match wins", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place(".stignore", "!/.muse\n.DS_Store\n")
        yield* muse.open
        const lines = muse.read(".stignore").split("\n")
        expect(lines.indexOf("/.muse/cache.sqlite*")).toBeLessThan(lines.indexOf("!/.muse"))
        expect(muse.read(".stignore").endsWith("!/.muse\n.DS_Store\n")).toBe(true)
      }),
    ),
  )

  it.effect("on a reader too, since .stignore never syncs", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* laptop(muse)
        yield* muse.open
        expect(muse.read(".stignore")).toContain("/.muse/cache.sqlite*")
      }),
    ),
  )

  it.effect("a .stignore Muse can't read never stops the vault opening, or gets replaced", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place(".stignore/inside", "x")
        yield* muse.open
        expect(muse.list(".stignore")).toEqual(["inside"])
      }),
    ),
  )
})

it.effect("nothing in .muse names a path outside the vault or above it", () =>
  withHarness((muse) =>
    Effect.gen(function* () {
      yield* muse.open
      yield* arrive(muse)
      muse.place("Inbox/Other/broken.mp3", "not audio")
      muse.emit("Inbox/Other/broken.mp3")
      yield* muse.inboxWhen((s) => s.tracks.some((t) => t.state === "unplayable"))
      muse.onMove((from, to) => new FileMoveFailed({ from, to, cause: `EACCES: rename '${from}' -> '${to}'` }))
      yield* Effect.flip(muse.client.Approve({ path: SONG }))
      muse.onMove(() => Effect.void)
      yield* muse.client.Approve({ path: SONG })
      yield* muse.client.Undo({ entry: null })
      expect((yield* muse.history).find(({ state }) => state === "failed")?.reason).toContain(`rename '${SONG}'`)
      yield* muse.stop
      for (const entry of readdirSync(muse.abs(".muse"), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        const text = readFileSync(join(entry.parentPath, entry.name)).toString("latin1")
        expect(text.includes(muse.root), entry.name).toBe(false)
      }
    }),
  ),
)

it.effect("the machine keeps its id, and the last vault", () =>
  withHarness((muse) =>
    Effect.gen(function* () {
      const file = join(muse.root, "machine.json")
      const { machine } = JSON.parse(readFileSync(file, "utf8"))
      yield* muse.open
      yield* muse.restart
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ lastVault: muse.vault, machine })
      yield* muse.stop
      writeFileSync(file, "damaged")
      yield* muse.restart
      expect(JSON.parse(readFileSync(file, "utf8")).machine).not.toBe(machine)
    }),
  ),
)
