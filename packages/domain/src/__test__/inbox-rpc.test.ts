import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"

import { names, withHarness } from "./harness.ts"

const drop = (muse: Parameters<Parameters<typeof withHarness>[0]>[0], path: string, freq = 440) => {
  muse.place(path, { freq })
  muse.emit(path)
}

const settled = (state: { tracks: readonly { state: string }[] }) => state.tracks.every((t) => t.state !== "reading")

describe("opening a vault", () => {
  it.effect("starts with no vault", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* muse.currentInbox).toEqual({
          vault: null,
          unavailable: null,
          tracks: [],
          conflicts: [],
          libraryLeft: null,
        })
      }),
    ),
  )

  it.effect("creates every missing room", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const info = yield* muse.open
        expect(info).toEqual({ path: muse.vault, name: "vault" })
        expect(muse.list(".")).toEqual([".muse", ".stignore", "Cold storage", "Inbox", "Library"])
        expect(muse.list("Inbox")).toEqual(["Beatport", "Downtify", "Other", "WIP"])
        expect((yield* muse.currentInbox).vault).toEqual(info)
      }),
    ),
  )

  it.effect("opening twice changes nothing on disk and keeps one watcher per room", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place("Library/keeper.mp3", "audio bytes")
        muse.place("Inbox/WIP/v1.wav", { freq: 300 })
        yield* muse.open
        yield* muse.inboxWhen((s) => names(s).length === 1 && settled(s))
        const before = [muse.list("."), muse.list("Inbox"), muse.works(), muse.read("Library/keeper.mp3")]

        yield* muse.open
        const state = yield* muse.inboxWhen((s) => names(s).length === 1 && settled(s))
        expect([muse.list("."), muse.list("Inbox"), muse.works(), muse.read("Library/keeper.mp3")]).toEqual(before)
        expect(names(state)).toEqual(["v1.wav"])

        drop(muse, "Inbox/WIP/v2.wav", 310)
        expect(names(yield* muse.inboxWhen((s) => s.tracks.length === 2))).toEqual(["v1.wav", "v2.wav"])
        expect(muse.watcherStarts()).toBe(3)
      }),
    ),
  )

  it.effect("refuses a folder that is not there, and keeps the open vault", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const error = yield* Effect.flip(muse.client.OpenVault({ path: join(muse.root, "gone") }))
        expect(error._tag).toBe("VaultUnavailable")
        expect(existsSync(join(muse.root, "gone"))).toBe(false)
        expect((yield* muse.currentInbox).vault?.path).toBe(muse.vault)
      }),
    ),
  )

  it.effect("refuses a file, and a vault whose room is a file", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        writeFileSync(join(muse.root, "a-file"), "x")
        const notFolder = yield* Effect.flip(muse.client.OpenVault({ path: join(muse.root, "a-file") }))
        expect(notFolder).toMatchObject({ _tag: "VaultUnavailable", reason: "That is a file, not a folder." })
        muse.place("Library", "not a folder")
        expect((yield* Effect.flip(muse.open))._tag).toBe("VaultUnavailable")
      }),
    ),
  )

  it.effect("asks the shell for the folder", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* muse.client.ChooseVaultFolder()).toBe(muse.vault)
        muse.chooseNext(null)
        expect(yield* muse.client.ChooseVaultFolder()).toBeNull()
      }),
    ),
  )

  it.effect("switching vaults shows only the new vault's Inbox", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Other/old.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1)
        const second = join(muse.root, "second")
        mkdirSync(second)
        yield* muse.client.OpenVault({ path: second })
        drop(muse, "Inbox/Other/late.wav", 500)
        yield* muse.pass(10_000)
        const state = yield* muse.currentInbox
        expect(state.vault?.path).toBe(second)
        expect(names(state)).toEqual([])
      }),
    ),
  )

  it.effect("the last vault opens again by itself", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.restart
        const state = yield* muse.inboxWhen((s) => s.vault !== null)
        expect(state.vault?.path).toBe(muse.vault)
      }),
    ),
  )

  it.effect("says so when the last vault is gone, and does not recreate it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.stop
        muse.remove(".")
        yield* muse.restart
        const state = yield* muse.inboxWhen((s) => s.unavailable !== null)
        expect(state.vault).toBeNull()
        expect(state.unavailable?.path).toBe(muse.vault)
        expect(existsSync(muse.vault)).toBe(false)
      }),
    ),
  )
})

describe("arrivals", () => {
  it.effect.each(["Downtify", "Beatport", "WIP", "Other"] as const)(
    "a file dropped in %s appears with that Source",
    (source) =>
      withHarness((muse) =>
        Effect.gen(function* () {
          yield* muse.open
          drop(muse, `Inbox/${source}/track.wav`)
          const state = yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
          expect(state.tracks[0]).toMatchObject({
            path: `Inbox/${source}/track.wav`,
            fileName: "track.wav",
            source,
            state: "read",
            format: "wav",
          })
        }),
      ),
  )

  it.effect("the stream sends each change without being asked", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const seen: number[] = []
        const watching = yield* muse.client.WatchInbox().pipe(
          Stream.runForEach((s) => Effect.sync(() => void seen.push(s.tracks.length))),
          Effect.forkChild,
        )
        drop(muse, "Inbox/WIP/a.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        muse.remove("Inbox/WIP/a.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 0)
        yield* muse.breathe()
        yield* Fiber.interrupt(watching)
        expect(seen[0]).toBe(0)
        expect(seen).toContain(1)
        expect(seen.at(-1)).toBe(0)
      }),
    ),
  )

  it.effect("finds files in nested folders, and whole folders moved in at once", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Inbox/Downtify/Artist/Album/one.wav", { freq: 300 })
        muse.place("Inbox/Downtify/Artist/Album/two.wav", { freq: 310 })
        muse.emit("Inbox/Downtify/Artist")
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 2 && settled(s))
        expect(state.tracks.map((t) => t.source)).toEqual(["Downtify", "Downtify"])
      }),
    ),
  )

  it.effect("finds files that arrived while the app was closed", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.stop
        muse.place("Inbox/Beatport/while-away.wav", { freq: 300 })
        yield* muse.restart
        expect(names(yield* muse.inboxWhen((s) => s.tracks.length === 1))).toEqual(["while-away.wav"])
      }),
    ),
  )

  it.effect("a folder name's case does not change the Source", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place("Inbox/downtify/track.wav", { freq: 300 })
        yield* muse.open
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 1)
        expect(state.tracks[0]?.source).toBe("Downtify")
      }),
    ),
  )

  it.effect("loose files and unknown folders count as Other", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/loose.wav", 300)
        drop(muse, "Inbox/Bandcamp/new.wav", 310)
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 2)
        expect(state.tracks.map((t) => t.source)).toEqual(["Other", "Other"])
      }),
    ),
  )

  it.effect("temp files, conflict copies and junk never appear", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const junk = [
          "Inbox/Downtify/.syncthing.track.wav.tmp",
          "Inbox/Downtify/~syncthing~track.wav.tmp",
          "Inbox/Downtify/.hidden.wav",
          "Inbox/Downtify/._track.wav",
          "Inbox/Downtify/track.sync-conflict-20261127-101500-ABCDEF7.wav",
          "Inbox/Downtify/track.sync-conflict-20261127-101500.wav",
          "Inbox/Downtify/.stversions/old.wav",
          "Inbox/Downtify/track.wav.download/track.wav",
          "Inbox/Downtify/track.aiff.1234.muse-partial",
          "Inbox/Downtify/cover.jpg",
          "Inbox/Downtify/notes.txt",
          "Inbox/Downtify/track.mp3.part",
          "Inbox/Downtify/track.mp3.crdownload",
        ]
        for (const [i, path] of junk.entries()) drop(muse, path, 400 + i)
        muse.emit("Inbox/Downtify")
        drop(muse, "Inbox/Downtify/real.wav", 900)
        yield* muse.inboxWhen((s) => s.tracks.length > 0 && settled(s))
        yield* muse.pass(10_000)
        expect(names(yield* muse.currentInbox)).toEqual(["real.wav"])
        expect(muse.works()).toHaveLength(1)

        yield* muse.restart
        yield* muse.inboxWhen((s) => s.tracks.length > 0)
        yield* muse.pass(10_000)
        expect(names(yield* muse.currentInbox)).toEqual(["real.wav"])
      }),
    ),
  )

  it.effect("a track whose title only looks like a conflict copy still appears", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Other/Artist - sync-conflict (Mix).wav")
        expect(yield* muse.inboxWhen((s) => s.tracks.length === 1)).toBeTruthy()
      }),
    ),
  )

  it.effect("a file waits until its size stops changing", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        let body = "RIFF"
        muse.place("Inbox/Beatport/slow.aiff", body)
        muse.emit("Inbox/Beatport/slow.aiff")
        for (let i = 0; i < 6; i++) {
          yield* muse.breathe(25)
          body += "more audio "
          // No event for the growth itself: the domain must look at the size.
          muse.place("Inbox/Beatport/slow.aiff", body)
          yield* muse.pass(2_000)
          expect(names(yield* muse.currentInbox)).toEqual([])
        }
        expect(muse.identity.probeCalls()).toBe(0)
        expect(names(yield* muse.inboxWhen((s) => s.tracks.length === 1))).toEqual(["slow.aiff"])
      }),
    ),
  )

  it.effect("an empty file waits for its contents", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Inbox/Beatport/empty.wav", "")
        muse.emit("Inbox/Beatport/empty.wav")
        yield* muse.pass(10_000)
        yield* muse.pass(10_000)
        expect(names(yield* muse.currentInbox)).toEqual([])
        drop(muse, "Inbox/Beatport/empty.wav")
        expect(names(yield* muse.inboxWhen((s) => s.tracks.length === 1))).toEqual(["empty.wav"])
      }),
    ),
  )

  it.effect("a file that will not decode is shown as unplayable", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Inbox/WIP/broken.wav", "not audio")
        muse.emit("Inbox/WIP/broken.wav")
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        expect(state.tracks[0]).toMatchObject({ state: "unplayable", unplayableReason: "test fixture", source: "WIP" })
        expect(muse.works()).toEqual([])
      }),
    ),
  )

  it.effect("a replaced file is read again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Inbox/WIP/mix.wav", "not audio")
        muse.emit("Inbox/WIP/mix.wav")
        yield* muse.inboxWhen((s) => s.tracks[0]?.state === "unplayable")
        drop(muse, "Inbox/WIP/mix.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && s.tracks[0]?.state === "read")
      }),
    ),
  )

  it.effect("a rename that only changes case leaves one track", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/WIP/Track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        muse.move("Inbox/WIP/Track.wav", "Inbox/WIP/track.wav")
        yield* muse.inboxWhen((s) => names(s).includes("track.wav") && settled(s))
        expect(names(yield* muse.currentInbox)).toEqual(["track.wav"])
      }),
    ),
  )

  it.effect("removing a folder removes everything that was in it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Downtify/Album/one.wav", 300)
        drop(muse, "Inbox/Downtify/Album two.wav", 310)
        yield* muse.inboxWhen((s) => s.tracks.length === 2 && settled(s))
        muse.remove("Inbox/Downtify/Album")
        expect(names(yield* muse.inboxWhen((s) => s.tracks.length === 1))).toEqual(["Album two.wav"])
      }),
    ),
  )
})

describe("Source in .muse/", () => {
  it.effect("is recorded by identity, with no absolute path", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Beatport/track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        const works = muse.works()
        expect(works).toHaveLength(1)
        expect(parse(works[0]!)).toMatchObject({ sources: { wav: "Beatport" } })
        expect(works[0]).not.toContain(muse.root)
      }),
    ),
  )

  it.effect("is remembered after the file leaves the Inbox and the cache is deleted", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Beatport/track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        muse.move("Inbox/Beatport/track.wav", "Library/track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 0)
        yield* muse.stop
        for (const name of muse.list(".muse")) if (name.startsWith("cache.sqlite")) muse.remove(`.muse/${name}`)
        yield* muse.restart

        // Back in the Inbox but in no Source's folder, so only `.muse/` can know.
        muse.move("Library/track.wav", "Inbox/track.wav")
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        expect(state.tracks[0]?.source).toBe("Beatport")
      }),
    ),
  )

  it.effect.each(["in order", "arrival first"] as const)(
    "moving a file to another Source's folder corrects it (%s)",
    (reported) =>
      withHarness((muse) =>
        Effect.gen(function* () {
          yield* muse.open
          drop(muse, "Inbox/Other/track.wav")
          yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
          muse.move("Inbox/Other/track.wav", "Inbox/Beatport/track.wav", reported)
          yield* muse.inboxWhen((s) => s.tracks.length === 1 && s.tracks[0]?.source === "Beatport" && settled(s))
          expect(parse(muse.works()[0]!).sources).toEqual({ wav: "Beatport" })
        }),
      ),
  )

  it.effect("keeps hand edits and fields Muse does not know", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Other/track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        const file = `.muse/works/${muse.list(".muse/works")[0]}`
        muse.place(file, `# my note\n${muse.read(file)}mine: kept\n`)
        muse.move("Inbox/Other/track.wav", "Inbox/WIP/track.wav")
        yield* muse.inboxWhen((s) => s.tracks[0]?.source === "WIP" && settled(s))
        expect(muse.read(file)).toContain("# my note")
        expect(parse(muse.read(file))).toMatchObject({ mine: "kept", sources: { wav: "WIP" } })
      }),
    ),
  )

  it.effect("a work file that is not valid YAML is left alone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Other/track.wav")
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        const file = `.muse/works/${muse.list(".muse/works")[0]}`
        muse.place(file, "sources: {wav: [")
        muse.move("Inbox/Other/track.wav", "Inbox/WIP/track.wav")
        yield* muse.inboxWhen((s) => s.tracks[0]?.path === "Inbox/WIP/track.wav" && settled(s))
        expect(muse.read(file)).toBe("sources: {wav: [")
      }),
    ),
  )

  it.effect("a second copy of the same audio does not rewrite the first one's Source", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        drop(muse, "Inbox/Beatport/first.wav", 440)
        yield* muse.inboxWhen((s) => s.tracks.length === 1 && settled(s))
        drop(muse, "Inbox/Downtify/second.wav", 440)
        const state = yield* muse.inboxWhen((s) => s.tracks.length === 2 && settled(s))
        expect(parse(muse.works()[0]!).sources).toEqual({ wav: "Beatport" })
        expect(state.tracks.map((t) => t.source).sort()).toEqual(["Beatport", "Downtify"])
      }),
    ),
  )
})

describe("the cache", () => {
  const fill = (muse: Parameters<Parameters<typeof withHarness>[0]>[0]) =>
    Effect.gen(function* () {
      yield* muse.open
      drop(muse, "Inbox/Beatport/a.wav", 300)
      drop(muse, "Inbox/WIP/b.wav", 310)
      muse.place("Inbox/Other/c.wav", "not audio")
      muse.emit("Inbox/Other/c.wav")
      return yield* muse.inboxWhen((s) => s.tracks.length === 3 && settled(s))
    })

  it.effect("unchanged files are not read again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const before = yield* fill(muse)
        const probes = muse.identity.probeCalls()
        yield* muse.restart
        const after = yield* muse.inboxWhen((s) => s.tracks.length === 3 && settled(s))
        expect(after).toEqual(before)
        expect(muse.identity.probeCalls()).toBe(probes)
      }),
    ),
  )

  it.effect.each([
    ["deleted", null],
    ["corrupt", "this is not a database, and never was one"],
  ] as const)("a %s cache is rebuilt to the same state", ([, contents]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const before = yield* fill(muse)
        const works = muse.works()
        yield* muse.stop
        for (const name of muse.list(".muse")) if (name.startsWith("cache.sqlite")) muse.remove(`.muse/${name}`)
        if (contents) muse.place(".muse/cache.sqlite", contents)
        yield* muse.restart
        const after = yield* muse.inboxWhen((s) => s.tracks.length === 3 && settled(s))
        expect(after).toEqual(before)
        expect(muse.works()).toEqual(works)

        // Rebuilt on disk, not only in memory.
        const probes = muse.identity.probeCalls()
        yield* muse.restart
        yield* muse.inboxWhen((s) => s.tracks.length === 3 && settled(s))
        expect(muse.identity.probeCalls()).toBe(probes)
      }),
    ),
  )

  it.effect("a cache from the old app is replaced", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const { Database } = yield* Effect.promise(() => import("bun:sqlite"))
        mkdirSync(muse.abs(".muse"))
        const old = new Database(muse.abs(".muse/cache.sqlite"))
        old.exec("CREATE TABLE tracks (path TEXT PRIMARY KEY, identity TEXT NOT NULL); PRAGMA user_version = 0")
        old.close()
        expect((yield* fill(muse)).tracks).toHaveLength(3)
        const probes = muse.identity.probeCalls()
        yield* muse.restart
        yield* muse.inboxWhen((s) => s.tracks.length === 3 && settled(s))
        expect(muse.identity.probeCalls()).toBe(probes)
      }),
    ),
  )
})
