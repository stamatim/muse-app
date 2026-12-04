import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { Genres, InboxState, TagEdits } from "@muse/contract"

import type { CatalogTrack } from "../ports.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { put } from "./keepers.ts"

const PATH = "Inbox/Beatport/oxbow.aiff"
const OTHER = "Inbox/Beatport/delta.aiff"
const ISRC = "GBAAA2500001"
const OTHER_ISRC = "GBAAA2500002"

type Track = InboxState["tracks"][number]

const beatportTrack = (id: string, tags: TagEdits): CatalogTrack => ({
  id,
  title: tags.title ?? "",
  artists: [tags.artist ?? ""],
  remixers: [],
  durationSecs: 1,
  tags: { label: "Undertow", ...tags },
  cover: null,
})

const OXBOW = beatportTrack("101", { title: "Oxbow", artist: "Noor Hask", isrc: ISRC, genres: "Tech House" })
const DELTA = beatportTrack("102", { title: "Delta", artist: "Noor Hask", isrc: OTHER_ISRC, genres: "Tech House" })

const trackWhen = (muse: Harness, check: (track: Track) => boolean, path = PATH) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const place = (
  muse: Harness,
  tags: Partial<AudioTags> = {},
  { path = PATH, freq = 440 }: { path?: string; freq?: number } = {},
) =>
  Effect.gen(function* () {
    yield* put(muse, path, { freq, cover: 800 })
    yield* muse.engine.writeTags(muse.abs(path), { title: "Oxbow", artist: "Noor Hask", hasCover: true, ...tags })
  })

const isMatched = (track: Track) => track.state === "read" && track.match?.state === "matched"

const genres = (muse: Harness) =>
  Effect.suspend(() => muse.client.WatchGenres().pipe(Stream.take(1), Stream.runCollect)).pipe(
    Effect.map(([first]): Genres => first!),
  )

/** Signed in to Beatport, with these genres of my own. */
const withGenres = (muse: Harness, mine: readonly string[]) =>
  Effect.gen(function* () {
    muse.beatport.has([OXBOW, DELTA])
    yield* muse.open
    yield* muse.beatport.signIn
    yield* muse.client.SetGenres({ genres: mine })
  })

const inFile = (muse: Harness, path = PATH) => muse.engine.readTags(muse.abs(path))

describe("my genre list", () => {
  it.effect("is kept in .muse/ as I typed it, once each, and every Mac has it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        expect(yield* genres(muse)).toEqual({ genres: [], beatport: {} })
        yield* muse.client.SetGenres({ genres: [" House ", "Techno", "house", "", "Melodic House & Techno"] })
        expect(yield* genres(muse)).toEqual({ genres: ["House", "Techno", "Melodic House & Techno"], beatport: {} })
        expect(muse.read(".muse/genres.yaml")).toContain("Melodic House & Techno")

        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        const theirs = yield* other.client.WatchGenres().pipe(Stream.take(1), Stream.runCollect)
        expect(theirs[0]).toEqual({ genres: ["House", "Techno", "Melodic House & Techno"], beatport: {} })
        const refused = yield* Effect.flip(other.client.SetGenres({ genres: ["Trance"] }))
        expect(refused._tag).toBe("NotWriter")
      }),
    ),
  )

  it.effect("refuses a genre too long for a tag", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const error = yield* Effect.flip(muse.client.SetGenres({ genres: ["House", "x".repeat(600)] }))
        expect(error).toMatchObject({ _tag: "GenreRejected", reason: "too long" })
        expect((yield* genres(muse)).genres).toEqual([])
      }),
    ),
  )

  it.effect("a file's genre counts only when it is one of mine, spelled my way", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.SetGenres({ genres: ["House", "Techno"] })
        yield* place(muse, { genres: "techno" }, { path: "Inbox/WIP/oxbow.wav" })
        yield* place(muse, { genres: "Electronic" }, { path: "Inbox/WIP/delta.wav", freq: 500 })
        const mine = yield* trackWhen(muse, (t) => t.state === "read", "Inbox/WIP/oxbow.wav")
        expect(mine).toMatchObject({ tags: { genres: "Techno" }, origins: { genres: "File" }, unmappedGenre: null })
        const theirs = yield* trackWhen(muse, (t) => t.state === "read", "Inbox/WIP/delta.wav")
        expect(theirs).toMatchObject({ tags: { genres: null }, origins: { genres: null }, others: { genres: [] } })
      }),
    ),
  )

  it.effect("what I type has to be one of mine", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.SetGenres({ genres: ["House", "Techno"] })
        const path = "Inbox/WIP/oxbow.wav"
        yield* place(muse, {}, { path })
        yield* trackWhen(muse, (t) => t.state === "read", path)
        const error = yield* Effect.flip(muse.client.EditTags({ path, edits: { genres: "Trance" } }))
        expect(error).toMatchObject({ _tag: "EditRejected", field: "genres", reason: "not a genre of yours" })
        yield* muse.client.EditTags({ path, edits: { genres: "house" } })
        expect(yield* trackWhen(muse, (t) => t.tags.genres !== null, path)).toMatchObject({
          tags: { genres: "House" },
          origins: { genres: "You" },
        })
        yield* muse.client.EditTags({ path, edits: { genres: null } })
        yield* trackWhen(muse, (t) => t.tags.genres === null && t.origins.genres === "You", path)
      }),
    ),
  )

  it.effect("taking a genre off it takes it off the tracks that had it, and its mappings", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House", "Techno"])
        yield* muse.client.MapGenre({ beatport: "Tech House", genre: "House" })
        yield* place(muse, { isrc: ISRC })
        yield* trackWhen(muse, (t) => isMatched(t) && t.tags.genres === "House")
        yield* muse.client.SetGenres({ genres: ["Techno"] })
        expect(yield* genres(muse)).toEqual({ genres: ["Techno"], beatport: {} })
        expect(yield* trackWhen(muse, (t) => t.tags.genres === null)).toMatchObject({ unmappedGenre: "Tech House" })
      }),
    ),
  )
})

describe("Beatport genre mapping", () => {
  it.effect("a Beatport genre that isn't mapped asks for a mapping, and gives no genre until then", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House", "Techno"])
        yield* place(muse, { isrc: ISRC, genres: "Electronic" })
        const track = yield* trackWhen(muse, isMatched)
        expect(track).toMatchObject({
          lane: "ready",
          unmappedGenre: "Tech House",
          tags: { genres: null },
          origins: { genres: null },
          others: { genres: [] },
        })

        // The file's own genre isn't one of mine, so it goes.
        const { path } = yield* muse.client.Approve({ path: PATH })
        expect((yield* inFile(muse, path)).genres ?? null).toBeNull()
      }),
    ),
  )

  it.effect("is mapped once and used for every later match, and kept in .muse/", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House", "Techno"])
        yield* place(muse, { isrc: ISRC })
        yield* trackWhen(muse, (t) => t.unmappedGenre === "Tech House")

        yield* muse.client.MapGenre({ beatport: "Tech House", genre: "House" })
        expect(yield* trackWhen(muse, (t) => t.tags.genres === "House")).toMatchObject({
          unmappedGenre: null,
          origins: { genres: "Beatport" },
        })
        expect(yield* genres(muse)).toEqual({ genres: ["House", "Techno"], beatport: { "Tech House": "House" } })
        expect(muse.read(".muse/genres.yaml")).toContain("Tech House: House")

        yield* place(muse, { title: "Delta", isrc: OTHER_ISRC }, { path: OTHER, freq: 500 })
        expect(yield* trackWhen(muse, isMatched, OTHER)).toMatchObject({
          tags: { genres: "House" },
          origins: { genres: "Beatport" },
          unmappedGenre: null,
        })

        const { path } = yield* muse.client.Approve({ path: OTHER })
        expect(yield* inFile(muse, path)).toMatchObject({ genres: "House" })
      }),
    ),
  )

  it.effect("a Beatport purchase's own genre is mapped the same way", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.SetGenres({ genres: ["House"] })
        yield* place(muse, { genres: "Tech House" })
        yield* trackWhen(muse, (t) => t.state === "read" && t.unmappedGenre === "Tech House")
        yield* muse.client.MapGenre({ beatport: "Tech House", genre: "House" })
        expect(yield* trackWhen(muse, (t) => t.tags.genres === "House")).toMatchObject({
          origins: { genres: "File" },
          unmappedGenre: null,
        })
      }),
    ),
  )

  it.effect("only maps to one of my genres, and can be forgotten", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House"])
        const error = yield* Effect.flip(muse.client.MapGenre({ beatport: "Tech House", genre: "Trance" }))
        expect(error).toMatchObject({ _tag: "GenreRejected", genre: "Trance", reason: "not a genre of yours" })
        yield* muse.client.MapGenre({ beatport: "Tech House", genre: "house" })
        expect((yield* genres(muse)).beatport).toEqual({ "Tech House": "House" })

        yield* place(muse, { isrc: ISRC })
        yield* trackWhen(muse, (t) => isMatched(t) && t.tags.genres === "House")
        yield* muse.client.MapGenre({ beatport: "Tech House", genre: null })
        expect((yield* genres(muse)).beatport).toEqual({})
        yield* trackWhen(muse, (t) => t.tags.genres === null && t.unmappedGenre === "Tech House")
      }),
    ),
  )

  it.effect("a Beatport genre can become one of mine and be mapped to itself in one go", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House"])
        yield* place(muse, { isrc: ISRC })
        yield* trackWhen(muse, (t) => t.unmappedGenre === "Tech House")
        yield* muse.client.MapGenre({ beatport: "Tech House", genre: "Tech House", add: true })
        expect(yield* genres(muse)).toEqual({
          genres: ["House", "Tech House"],
          beatport: { "Tech House": "Tech House" },
        })
        yield* trackWhen(muse, (t) => t.tags.genres === "Tech House" && t.unmappedGenre === null)
      }),
    ),
  )

  it.effect("changes close together are all kept", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withGenres(muse, ["House", "Techno"])
        yield* Effect.all(
          [
            muse.client.MapGenre({ beatport: "Tech House", genre: "House" }),
            muse.client.MapGenre({ beatport: "Peak Time", genre: "Techno" }),
            muse.client.MapGenre({ beatport: "Minimal", genre: "Techno" }),
          ],
          { concurrency: "unbounded" },
        )
        expect((yield* genres(muse)).beatport).toEqual({
          "Tech House": "House",
          "Peak Time": "Techno",
          Minimal: "Techno",
        })
      }),
    ),
  )

  it.effect("a reader can't map", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.SetGenres({ genres: ["House"] })
        const other = yield* muse.also("Laptop")
        yield* other.client.OpenVault({ path: muse.vault })
        const error = yield* Effect.flip(other.client.MapGenre({ beatport: "Tech House", genre: "House" }))
        expect(error._tag).toBe("NotWriter")
      }),
    ),
  )
})
