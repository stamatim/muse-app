import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import { type InboxState, MAX_COVER_BYTES, type Source } from "@muse/contract"

import { inspectCover } from "../cover.ts"
import { FileMoveFailed } from "../errors.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, names, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const FULL: AudioTags = {
  title: "Night Ferry (Original Mix)",
  artist: "Halden Rue; Saule",
  label: "Undertow",
  isrc: "GBXYZ2600412",
  hasCover: false,
}

type Cover = { readonly kind: Parameters<typeof picture>[0]; readonly side: number } | "none"

const arrive = (
  muse: Harness,
  path: string,
  options: { tags?: Partial<AudioTags>; cover?: Cover; freq?: number } = {},
) =>
  Effect.gen(function* () {
    muse.place(path, { freq: options.freq ?? 440 })
    yield* muse.engine.writeTags(muse.abs(path), { ...FULL, ...options.tags })
    const cover = options.cover ?? { kind: "jpeg", side: 800 }
    if (cover !== "none") {
      const bytes = yield* picture(cover.kind, cover.side, cover.side)
      yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", bytes)
    }
    muse.emit(path)
    return yield* trackWhen(muse, path, (track) => track.state !== "reading")
  })

const trackWhen = (muse: Harness, path: string, check: (track: InboxState["tracks"][number]) => boolean) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const journal = (muse: Harness) => (muse.exists(".muse/journal") ? muse.list(".muse/journal") : [])

describe("Required fields", () => {
  const NOTHING = { title: null, artist: null, label: null, isrc: null }
  it.effect.each([
    ["Beatport", ["Title", "Artist", "Cover", "ISRC", "Label"]],
    ["Downtify", ["Title", "Artist", "Cover", "ISRC", "Label"]],
    ["WIP", ["Title", "Artist", "Cover"]],
    ["Other", ["Title", "Artist", "Cover"]],
  ] as const)("%s needs %j", ([source, fields]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const bare = yield* arrive(muse, `Inbox/${source}/bare.wav`, { tags: NOTHING, cover: "none", freq: 300 })
        expect(bare.missing.map((m) => m.field)).toEqual(fields)
        expect(bare).toMatchObject({ lane: "attention", targetName: null })

        const full = yield* arrive(muse, `Inbox/${source}/full.wav`, { freq: 310 })
        expect(full).toMatchObject({
          lane: "ready",
          missing: [],
          coverSide: 800,
          // A WIP's WAV goes into the Library as an AIFF (#70).
          targetName: `Halden Rue, Saule - Night Ferry (Original Mix).${source === "WIP" ? "aiff" : "wav"}`,
        })
      }),
    ),
  )

  it.effect.each(["title", "artist", "isrc", "label"] as const)("Beatport without %s needs you", (field) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const track = yield* arrive(muse, "Inbox/Beatport/a.wav", { tags: { [field]: "  " } })
        expect(track.lane).toBe("attention")
        expect(track.missing.map((m) => m.field.toLowerCase())).toEqual([field])
      }),
    ),
  )

  it.effect("a cover under 500 px or that won’t decode needs you", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const small = yield* arrive(muse, "Inbox/WIP/small.wav", { cover: { kind: "jpeg", side: 499 }, freq: 300 })
        expect(small).toMatchObject({ lane: "attention", missing: [{ field: "Cover", reason: "too small" }] })

        muse.place("Inbox/WIP/bad.wav", { freq: 310 })
        yield* muse.engine.writeTags(muse.abs("Inbox/WIP/bad.wav"), FULL)
        yield* muse.engine.writeCover(muse.abs("Inbox/WIP/bad.wav"), "image/jpeg", Buffer.from("nope"))
        muse.emit("Inbox/WIP/bad.wav")
        const bad = yield* trackWhen(muse, "Inbox/WIP/bad.wav", (t) => t.lane !== null)
        expect(bad).toMatchObject({ lane: "attention", missing: [{ field: "Cover", reason: "unreadable" }] })
      }),
    ),
  )

  it.effect("the lane survives a restart without reading the file again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const before = yield* arrive(muse, "Inbox/Beatport/a.wav")
        const probes = muse.identity.probeCalls()
        yield* muse.restart
        expect(yield* trackWhen(muse, "Inbox/Beatport/a.wav", (t) => t.lane !== null)).toEqual(before)
        expect(muse.identity.probeCalls()).toBe(probes)
      }),
    ),
  )
})

describe("approve", () => {
  it.effect("renames and moves a Ready track into the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Beatport/raw name.wav")
        const audio = readFileSync(muse.abs("Inbox/Beatport/raw name.wav"))
        const { path: to } = yield* muse.client.Approve({ path: "Inbox/Beatport/raw name.wav" })
        expect(to).toBe("Library/Halden Rue, Saule - Night Ferry (Original Mix).wav")
        expect(readFileSync(muse.abs(to)).equals(audio)).toBe(true)
        expect(muse.list("Inbox/Beatport")).toEqual([])
        expect(names(yield* muse.currentInbox)).toEqual([])
      }),
    ),
  )

  it.effect("the Journal has the entry before the file moves", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Other/a.wav")
        expect(journal(muse)).toEqual([])
        const seen: { entries: number; fileThere: boolean }[] = []
        muse.onMove(() =>
          Effect.sync(() => {
            seen.push({ entries: journal(muse).length, fileThere: muse.exists("Inbox/Other/a.wav") })
          }),
        )
        yield* muse.client.Approve({ path: "Inbox/Other/a.wav" })
        expect(seen).toEqual([{ entries: 1, fileThere: true }])
      }),
    ),
  )

  it.effect("nothing moves when the Journal can’t be written", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav")
        muse.place(".muse/journal", "a file in the way")
        const error = yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/a.wav" }))
        expect(error._tag).toBe("ChangeFailed")
        expect(muse.list("Library")).toEqual([])
        expect(muse.exists("Inbox/WIP/a.wav")).toBe(true)
      }),
    ),
  )

  it.effect("a track that needs you is refused, and says why", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Beatport/a.wav", { tags: { label: null }, cover: "none" })
        const error = yield* Effect.flip(muse.client.Approve({ path: "Inbox/Beatport/a.wav" }))
        expect(error).toMatchObject({ _tag: "NotReady", reason: "Still needs Cover, Label." })
        expect(muse.list("Library")).toEqual([])
        expect(journal(muse)).toEqual([])
      }),
    ),
  )

  it.effect.each(["Inbox/WIP/gone.wav", "../outside.wav", "Library/x.wav", ""])("refuses %j", (path) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        expect((yield* Effect.flip(muse.client.Approve({ path })))._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect("refuses before a vault is open", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect((yield* Effect.flip(muse.client.Approve({ path: "Inbox/a.wav" })))._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect("a file that changed since it was read is read again instead", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav")
        muse.place("Inbox/WIP/a.wav", { freq: 999 })
        const error = yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/a.wav" }))
        expect(error._tag).toBe("NotReady")
        // The new audio carries no tags, so it is no longer ready.
        yield* trackWhen(muse, "Inbox/WIP/a.wav", (t) => t.lane === "attention")
        expect(muse.list("Library")).toEqual([])
      }),
    ),
  )

  it.effect("never overwrites a Library file", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const taken = "Library/Halden Rue, Saule - Night Ferry (Original Mix).wav"
        muse.place(taken, "already here")
        yield* arrive(muse, "Inbox/Other/a.wav")
        const error = yield* Effect.flip(muse.client.Approve({ path: "Inbox/Other/a.wav" }))
        expect(error).toMatchObject({ _tag: "NameTaken", taken })
        expect(muse.read(taken)).toBe("already here")
        expect(muse.exists("Inbox/Other/a.wav")).toBe(true)
        expect(journal(muse)).toEqual([])
      }),
    ),
  )

  it.effect("two tracks wanting one name: the first gets it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Other/a.wav", { freq: 300 })
        yield* arrive(muse, "Inbox/Other/b.wav", { freq: 310 })
        const results = yield* Effect.all(
          [muse.client.Approve({ path: "Inbox/Other/a.wav" }), muse.client.Approve({ path: "Inbox/Other/b.wav" })].map(
            (approve) => Effect.match(approve, { onSuccess: () => "moved", onFailure: (e) => e._tag }),
          ),
          { concurrency: "unbounded" },
        )
        expect(results.sort()).toEqual(["NameTaken", "moved"])
        expect(muse.list("Library")).toHaveLength(1)
        expect(muse.list("Inbox/Other")).toHaveLength(1)
      }),
    ),
  )

  it.effect("a refused move leaves the track Ready where it was", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav")
        muse.onMove((from, to) => Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })))
        const error = yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/a.wav" }))
        expect(error).toMatchObject({ _tag: "ChangeFailed", reason: "disk full" })
        expect((yield* trackWhen(muse, "Inbox/WIP/a.wav", () => true)).lane).toBe("ready")

        muse.onMove(() => Effect.void)
        yield* muse.client.Approve({ path: "Inbox/WIP/a.wav" })
        expect(muse.list("Library")).toHaveLength(1)
      }),
    ),
  )

  it.effect("a move refused after the cover was rewritten can be tried again at once", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav", { cover: { kind: "png", side: 2000 } })
        muse.onMove((from, to) =>
          to.includes("Library") ? Effect.fail(new FileMoveFailed({ from, to, cause: "disk full" })) : Effect.void,
        )
        expect((yield* Effect.flip(muse.client.Approve({ path: "Inbox/WIP/a.wav" })))._tag).toBe("ChangeFailed")
        muse.onMove(() => Effect.void)
        yield* muse.client.Approve({ path: "Inbox/WIP/a.wav" })
        expect(muse.list("Library")).toHaveLength(1)
      }),
    ),
  )

  it.effect("a change that has begun finishes even if the page goes away", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Other/a.wav")
        let moving = false
        muse.onMove(() => Effect.sync(() => (moving = true)).pipe(Effect.andThen(muse.breathe(80))))
        const approving = yield* muse.client.Approve({ path: "Inbox/Other/a.wav" }).pipe(Effect.forkChild)
        while (!moving) yield* muse.breathe(5)
        yield* Fiber.interrupt(approving)
        yield* muse.breathe(150)
        expect(muse.list("Library")).toHaveLength(1)
        expect(names(yield* muse.currentInbox)).toEqual([])
      }),
    ),
  )

  it.effect("normalises the cover on the way", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Beatport/a.wav", { cover: { kind: "png", side: 2000 } })
        const { path: to } = yield* muse.client.Approve({ path: "Inbox/Beatport/a.wav" })
        const cover = yield* muse.engine.readCover(muse.abs(to))
        expect(yield* inspectCover(cover!.bytes)).toEqual({ width: 1400, height: 1400, conforms: true })
        expect(muse.list("Inbox/Beatport")).toEqual([])
      }),
    ),
  )

  it.effect("a cover that already conforms is left byte for byte", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Beatport/a.wav")
        const before = yield* muse.engine.readCover(muse.abs("Inbox/Beatport/a.wav"))
        const { path: to } = yield* muse.client.Approve({ path: "Inbox/Beatport/a.wav" })
        const after = yield* muse.engine.readCover(muse.abs(to))
        expect(Buffer.from(after!.bytes).equals(Buffer.from(before!.bytes))).toBe(true)
      }),
    ),
  )
})

describe("un-process", () => {
  it.effect.each(["Downtify", "Beatport", "WIP", "Other"] as const)("returns a track to %s", (source: Source) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, `Inbox/${source}/a.wav`)
        const { path: inLibrary } = yield* muse.client.Approve({ path: `Inbox/${source}/a.wav` })
        const { path: back } = yield* muse.client.Unprocess({ path: inLibrary })
        expect(dirname(back)).toBe(`Inbox/${source}`)
        expect(muse.list("Library")).toEqual([])
        const track = yield* trackWhen(muse, back, (t) => t.state === "read")
        expect(track).toMatchObject({ source, lane: "ready" })
        expect(journal(muse)).toHaveLength(2)
      }),
    ),
  )

  it.effect("works after a restart and a lost cache", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/Beatport/a.wav")
        const { path: inLibrary } = yield* muse.client.Approve({ path: "Inbox/Beatport/a.wav" })
        yield* muse.stop
        for (const name of muse.list(".muse")) if (name.startsWith("cache.sqlite")) muse.remove(`.muse/${name}`)
        yield* muse.restart
        yield* muse.inboxWhen((s) => s.vault !== null)
        expect(dirname((yield* muse.client.Unprocess({ path: inLibrary })).path)).toBe("Inbox/Beatport")
      }),
    ),
  )

  it.effect("a file Muse has no record of goes to Other, and a taken name gets a number", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Library/by hand.wav", { freq: 300 })
        muse.place("Inbox/Other/by hand.wav", { freq: 310 })
        const before = readFileSync(muse.abs("Inbox/Other/by hand.wav"))
        expect((yield* muse.client.Unprocess({ path: "Library/by hand.wav" })).path).toBe("Inbox/Other/by hand (2).wav")
        expect(readFileSync(muse.abs("Inbox/Other/by hand.wav")).equals(before)).toBe(true)
      }),
    ),
  )

  it.effect.each([
    "Inbox/WIP/a.wav",
    "Library",
    "Library/gone.wav",
    "Library/../secret.wav",
    "Library/notes.txt",
    "Library/folder.wav",
    "/etc/passwd",
  ])("refuses %j", (path) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        muse.place("Inbox/WIP/a.wav", { freq: 300 })
        muse.place("secret.wav", { freq: 300 })
        muse.place("Library/notes.txt", "x")
        mkdirSync(muse.abs("Library/folder.wav"))
        expect((yield* Effect.flip(muse.client.Unprocess({ path })))._tag).toBe("NotReady")
        expect(muse.exists("secret.wav")).toBe(true)
        expect(journal(muse)).toEqual([])
      }),
    ),
  )
})

describe("setting a cover", () => {
  it.effect("makes the track Ready at once, and journals the old cover", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav", { cover: { kind: "jpeg", side: 300 } })
        yield* muse.client.SetCover({ path: "Inbox/WIP/a.wav", image: yield* picture("png", 1600, 900) })
        const track = (yield* muse.currentInbox).tracks[0]
        yield* trackWhen(muse, "Inbox/WIP/a.wav", (t) => t.lane === "ready")
        expect(track).toMatchObject({ coverSide: 900, lane: "ready" })
        const cover = yield* muse.engine.readCover(muse.abs("Inbox/WIP/a.wav"))
        expect(yield* inspectCover(cover!.bytes)).toMatchObject({ width: 900, height: 900, conforms: true })
        // The entry, and the cover it replaced.
        expect(journal(muse)).toHaveLength(2)
        expect(muse.list("Inbox/WIP")).toEqual(["a.wav"])
      }),
    ),
  )

  it.effect("a new cover gets a new revision, and GetCover returns it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const before = yield* arrive(muse, "Inbox/WIP/a.wav", { cover: "none" })
        expect(yield* muse.client.GetCover({ path: "Inbox/WIP/a.wav", size: "small" })).toBeNull()
        yield* muse.client.SetCover({ path: "Inbox/WIP/a.wav", image: yield* picture("jpeg", 800, 800) })
        const after = yield* trackWhen(muse, "Inbox/WIP/a.wav", (t) => t.lane === "ready")
        expect(after.revision).not.toBe(before.revision)
        const small = yield* muse.client.GetCover({ path: "Inbox/WIP/a.wav", size: "small" })
        expect(yield* inspectCover(small!.bytes)).toMatchObject({ width: 96, height: 96 })
        expect(yield* muse.client.GetCover({ path: "Inbox/../machine.json", size: "small" })).toBeNull()
      }),
    ),
  )

  it.effect.each([
    ["too small", () => picture("png", 400, 900)],
    ["unreadable", () => Effect.succeed<Uint8Array>(Buffer.from("a text file"))],
    ["too large", () => Effect.succeed(new Uint8Array(MAX_COVER_BYTES + 1))],
  ] as const)("an image that is %s changes nothing", ([reason, image]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav")
        const before = readFileSync(muse.abs("Inbox/WIP/a.wav"))
        const error = yield* Effect.flip(muse.client.SetCover({ path: "Inbox/WIP/a.wav", image: yield* image() }))
        expect(error).toMatchObject({ _tag: "CoverRejected", reason })
        expect(readFileSync(muse.abs("Inbox/WIP/a.wav")).equals(before)).toBe(true)
        expect(journal(muse)).toEqual([])
      }),
    ),
  )

  it.effect.each(["SetCover", "Approve"] as const)(
    "a write that would damage the audio never reaches the file (%s)",
    (command) =>
      withHarness((muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* arrive(muse, "Inbox/WIP/a.wav", { cover: { kind: "png", side: 2000 } })
          const before = readFileSync(muse.abs("Inbox/WIP/a.wav"))
          muse.damageAudio()
          const path = "Inbox/WIP/a.wav"
          const change: Effect.Effect<unknown, { readonly _tag: string }> =
            command === "Approve"
              ? muse.client.Approve({ path })
              : muse.client.SetCover({ path, image: yield* picture("jpeg", 800, 800) })
          expect((yield* Effect.flip(change))._tag).toBe("ChangeFailed")
          expect(readFileSync(muse.abs("Inbox/WIP/a.wav")).equals(before)).toBe(true)
          expect(muse.list("Inbox/WIP")).toEqual(["a.wav"])
          expect(muse.list("Library")).toEqual([])
        }),
      ),
  )

  it.effect("a file that changes while its cover is being written is left as it became", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav", { cover: "none" })
        muse.onCoverWrite(() => muse.place("Inbox/WIP/a.wav", "a newer version"))
        const image = yield* picture("jpeg", 800, 800)
        const error = yield* Effect.flip(muse.client.SetCover({ path: "Inbox/WIP/a.wav", image }))
        expect(error._tag).toBe("ChangeFailed")
        expect(muse.read("Inbox/WIP/a.wav")).toBe("a newer version")
        expect(muse.list("Inbox/WIP")).toEqual(["a.wav"])
      }),
    ),
  )

  it.effect("a half-written copy is cleared away when the swap fails", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* arrive(muse, "Inbox/WIP/a.wav", { cover: "none" })
        muse.onMove((from, to) => Effect.fail(new FileMoveFailed({ from, to, cause: "no" })))
        const image = yield* picture("jpeg", 800, 800)
        expect((yield* Effect.flip(muse.client.SetCover({ path: "Inbox/WIP/a.wav", image })))._tag).toBe("ChangeFailed")
        expect(muse.list("Inbox/WIP")).toEqual(["a.wav"])
      }),
    ),
  )
})

describe("with the real native module", () => {
  it.effect("an MP3 goes from bare to the Library with its audio unchanged", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          const path = "Inbox/Beatport/tone.mp3"
          copyFileSync(new URL("../../../../crates/identity/tests/fixtures/tone.mp3", import.meta.url), muse.abs(path))
          muse.emit(path)
          const bare = yield* trackWhen(muse, path, (t) => t.lane === "attention")
          expect(bare.missing.map((m) => m.field)).toEqual(["Title", "Artist", "Cover", "ISRC", "Label"])
          const audio = yield* muse.engine.probe(muse.abs(path))

          yield* muse.engine.writeTags(muse.abs(path), FULL)
          muse.emit(path)
          yield* trackWhen(muse, path, (t) => t.missing.length === 1)
          yield* muse.client.SetCover({ path, image: yield* picture("webp", 2000, 1500) })
          const ready = yield* trackWhen(muse, path, (t) => t.lane === "ready")
          expect(ready.coverSide).toBe(1400)

          const { path: to } = yield* muse.client.Approve({ path })
          expect(to).toMatch(/^Library\/Halden Rue, Saule - Night Ferry \(Original Mix\)\.mp3$/)
          const after = yield* muse.engine.probe(muse.abs(to))
          expect(after.identityHint).toBe(audio.identityHint)
          expect(after.pcmSha256).toBe(audio.pcmSha256)
          expect(after.tags).toMatchObject({ ...FULL, hasCover: true })
          const cover = yield* muse.engine.readCover(muse.abs(to))
          expect(yield* inspectCover(cover!.bytes)).toEqual({ width: 1400, height: 1400, conforms: true })
        }),
      { native: true },
    ),
  )
})
