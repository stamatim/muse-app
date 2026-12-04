import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import type { InboxState, TagEdits } from "@muse/contract"

import type { CatalogTrack } from "../ports.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { files, put, until } from "./keepers.ts"
import { picture } from "./pictures.ts"

const PATH = "Inbox/Downtify/oxbow.mp3"
const ISRC = "GBAAA2500001"
const COVER = "https://geo-media.beatport.com/image_size/1400x1400/oxbow.jpg"

type Track = InboxState["tracks"][number]

/** The fake native module says every file is a second long. */
const beatportTrack = (
  id: string,
  tags: TagEdits = {},
  { durationSecs = 1, cover = null, remixers = [] }: Partial<CatalogTrack> = {},
): CatalogTrack => {
  const all = { title: "Oxbow", artist: "Noor Hask", label: "Undertow", genres: "House", date: "2025-03-01", ...tags }
  return {
    id,
    title: all.title ?? "",
    artists: (all.artist ?? "").split(", "),
    remixers,
    durationSecs,
    tags: all,
    cover,
  }
}

const OXBOW = beatportTrack("101", { isrc: ISRC, catalogNumber: "UND001" })

const trackWhen = (muse: Harness, check: (track: Track) => boolean, path = PATH) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const now = (muse: Harness, path = PATH) =>
  Effect.map(muse.currentInbox, (s) => s.tracks.find((track) => track.path === path)!)

const place = (
  muse: Harness,
  tags: Partial<AudioTags> = {},
  { path = PATH, freq = 440, cover = 800 }: { path?: string; freq?: number; cover?: number } = {},
) =>
  Effect.gen(function* () {
    yield* put(muse, path, { freq, cover: cover || null })
    yield* muse.engine.writeTags(muse.abs(path), {
      title: "Oxbow",
      artist: "Noor Hask",
      hasCover: cover > 0,
      ...tags,
    })
  })

const settled = (track: Track) => track.state === "read" && track.match?.state !== "waiting"

/** Only these ever become a track's Genre (#65). */
const MY_GENRES = ["House", "Electronic"]

/** A signed-in vault, and one file in it that has been looked up. */
const enriched = (muse: Harness, tags: Partial<AudioTags> = {}, options: Parameters<typeof place>[2] = {}) =>
  Effect.gen(function* () {
    yield* muse.open
    yield* muse.client.SetGenres({ genres: MY_GENRES })
    yield* muse.beatport.signIn
    yield* place(muse, tags, options)
    return yield* trackWhen(muse, (track) => settled(track) && track.match !== null, options.path ?? PATH)
  })

const inFile = (muse: Harness, path = PATH) => muse.engine.readTags(muse.abs(path))

const questions = (muse: Harness) => muse.beatport.asked.filter((question) => !question.startsWith("cover"))

const sha = (bytes: Uint8Array | undefined) => bytes && createHash("sha256").update(bytes).digest("hex")

describe("signing in", () => {
  it.effect("is asked for and shown, and a wrong login is refused", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const wrong = yield* Effect.flip(muse.client.SignIn({ username: "noor", password: "wrong" }))
        expect(wrong).toMatchObject({ _tag: "SignInFailed", reason: "wrong login" })
        yield* muse.beatport.signIn
        yield* muse.client.SignOut()
      }),
    ),
  )

  it.effect("without it nothing is looked up and tracks don’t wait", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* muse.open
        yield* place(muse, { isrc: ISRC, label: "Undertow" })
        const track = yield* trackWhen(muse, (t) => t.state === "read")
        expect(track).toMatchObject({ lane: "ready", match: null })
        yield* muse.pass(5_000)
        expect(muse.beatport.asked).toEqual([])
        yield* muse.beatport.signIn
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
      }),
    ),
  )

  it.effect("one that ran out keeps tracks waiting until there is a new one", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* muse.beatport.set({ state: "expired", username: "noor" })
        yield* muse.open
        yield* place(muse, { isrc: ISRC, label: "Undertow" })
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.pass(5_000)
        expect(yield* now(muse)).toMatchObject({ lane: null, match: { state: "waiting" } })
        expect((yield* Effect.flip(muse.client.Approve({ path: PATH })))._tag).toBe("NotReady")
        yield* muse.beatport.signIn
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
      }),
    ),
  )
})

describe("looking a track up", () => {
  it.effect("goes by the track ID in a Beatport file’s name first", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const path = "Inbox/Beatport/10123_Oxbow_(Original Mix).aiff"
        muse.beatport.has([beatportTrack("10123", { label: "By ID" }, { durationSecs: 300 }), OXBOW])
        const track = yield* enriched(muse, { isrc: ISRC }, { path })
        expect(track).toMatchObject({ match: { state: "matched", by: "track ID" }, tags: { label: "By ID" } })
        expect(questions(muse)).toEqual(["id 10123"])
      }),
    ),
  )

  it.effect("a number in front of another Source’s file isn’t a track ID", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([beatportTrack("10123"), OXBOW])
        const track = yield* enriched(muse, { isrc: ISRC }, { path: "Inbox/Downtify/10123_Oxbow.mp3" })
        expect(track.match).toMatchObject({ by: "ISRC", track: { id: "101" } })
      }),
    ),
  )

  it.effect("then by ISRC, whatever the length", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const path = "Inbox/Beatport/10123_Oxbow.aiff"
        muse.beatport.has([{ ...OXBOW, durationSecs: 300 }])
        const track = yield* enriched(muse, { isrc: "gb-aaa-25-00001" }, { path })
        expect(track.match).toMatchObject({ state: "matched", by: "ISRC" })
        expect(questions(muse)).toEqual(["id 10123", `isrc ${ISRC}`])
      }),
    ),
  )

  it.effect("of an ISRC’s releases, the file’s own album, else the first", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([
          beatportTrack("3", { isrc: ISRC, album: "Best of 2026", date: "2026-01-01" }),
          beatportTrack("2", { isrc: ISRC, album: "Oxbow EP", date: "2025-03-01" }),
          beatportTrack("1", { isrc: ISRC, album: "Long", date: "2024-03-01" }, { durationSecs: 60 }),
        ])
        expect((yield* enriched(muse, { isrc: ISRC })).match?.track?.id).toBe("2")
        const other = "Inbox/Downtify/other.mp3"
        yield* place(muse, { isrc: ISRC, album: "Best Of 2026" }, { path: other, freq: 500 })
        const track = yield* trackWhen(muse, (t) => t.match?.state === "matched", other)
        expect(track.match?.track?.id).toBe("3")
      }),
    ),
  )

  it.effect("then by artist, title and length", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        const track = yield* enriched(muse, { isrc: "GBAAA2599999" })
        expect(track.match).toMatchObject({ state: "matched", by: "search" })
        expect(questions(muse)).toEqual(["isrc GBAAA2599999", "search Noor Hask Oxbow", "id 101"])
      }),
    ),
  )

  it.effect.each([
    [3, "matched"],
    [3.01, "pick"],
    [0, "matched"],
    [null, "pick"],
  ] as const)("a one-second file and one of %s seconds: %s", ([durationSecs, state]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([{ ...OXBOW, durationSecs }])
        expect((yield* enriched(muse)).match?.state).toBe(state)
      }),
    ),
  )

  it.effect.each([
    ["the original mix", "Oxbow", "Noor Hask", "Oxbow (Original Mix)", "Noor Hask", [], "matched"],
    ["a named mix", "Oxbow - Extended Mix", "Noor Hask", "Oxbow (Extended Mix)", "Noor Hask", [], "matched"],
    ["another mix", "Oxbow", "Noor Hask", "Oxbow (Extended Mix)", "Noor Hask", [], "pick"],
    ["accents and case", "ÓXBOW", "noor hásk", "Oxbow", "Noor Hask", [], "matched"],
    [
      "a remixer among the artists",
      "Oxbow (Saule Remix)",
      "Noor Hask, Saule",
      "Oxbow (Saule Remix)",
      "Noor Hask",
      ["Saule"],
      "matched",
    ],
    ["a featured artist in the title", "Oxbow (feat. Saule)", "Noor Hask", "Oxbow", "Noor Hask, Saule", [], "matched"],
    [
      "a featured artist without brackets",
      "Oxbow feat. Saule",
      "Noor Hask",
      "Oxbow (Original Mix)",
      "Noor Hask, Saule",
      [],
      "matched",
    ],
    [
      "one featured on both",
      "Oxbow (feat. Saule)",
      "Noor Hask",
      "Oxbow feat. Saule (Original Mix)",
      "Noor Hask",
      [],
      "matched",
    ],
    ["an artist short", "Oxbow", "Noor Hask", "Oxbow", "Noor Hask, Saule", [], "pick"],
    ["another artist too many", "Oxbow", "Noor Hask & Saule", "Oxbow", "Noor Hask", [], "pick"],
    ["another title", "Oxbow", "Noor Hask", "Night Ferry", "Noor Hask", [], "none"],
    ["another artist", "Oxbow", "Noor Hask", "Oxbow", "Someone Else", [], "none"],
  ] as const)("%s", ([, title, artist, theirTitle, theirArtist, remixers, state]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([beatportTrack("1", { title: theirTitle, artist: theirArtist }, { remixers })])
        expect((yield* enriched(muse, { title, artist })).match?.state).toBe(state)
      }),
    ),
  )

  it.effect("two recordings that both fit are the user’s to choose between; two releases of one aren’t", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW, beatportTrack("102", { isrc: "GBAAA2500002" })])
        expect((yield* enriched(muse)).match?.state).toBe("pick")
        muse.beatport.has([OXBOW, beatportTrack("103", { isrc: ISRC, date: "2024-01-01" })])
        const other = "Inbox/Downtify/other.mp3"
        yield* place(muse, {}, { path: other, freq: 500 })
        const track = yield* trackWhen(muse, (t) => t.match?.state === "matched", other)
        expect(track.match?.track?.id).toBe("103")
      }),
    ),
  )

  it.effect("search results that are short of fields are asked for in full", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW], [{ ...OXBOW, tags: { title: "Oxbow" } }])
        expect((yield* enriched(muse)).tags).toMatchObject({ label: "Undertow", catalogNumber: "UND001" })
      }),
    ),
  )

  it.effect.each(["WIP", "Other"])("never happens to one from %s", (source) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const path = `Inbox/${source}/oxbow.mp3`
        muse.beatport.has([OXBOW])
        yield* muse.open
        yield* muse.beatport.signIn
        yield* place(muse, { isrc: ISRC }, { path })
        const track = yield* trackWhen(muse, (t) => t.state === "read", path)
        yield* muse.pass(5_000)
        expect(muse.beatport.asked).toEqual([])
        expect(track).toMatchObject({ lane: "ready", match: null, tags: { label: null } })
        expect((yield* Effect.flip(muse.client.FindMatches({ path, text: "Oxbow" })))._tag).toBe("NotReady")
        expect((yield* Effect.flip(muse.client.ResolveMatch({ path, id: null })))._tag).toBe("NotReady")
        expect(muse.beatport.asked).toEqual([])
      }),
    ),
  )

  it.effect("what was found for a Beatport file isn’t used for a WIP with the same audio", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC })
        const path = "Inbox/WIP/oxbow.aiff"
        muse.place(path, { freq: 440 })
        muse.emit(path)
        const track = yield* trackWhen(muse, (t) => t.state === "read", path)
        expect(track).toMatchObject({ match: null, tags: { label: null } })
      }),
    ),
  )

  it.effect("happens once, also across restarts, until there is something else to ask", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const track = yield* enriched(muse)
        expect(track).toMatchObject({ lane: "attention", match: { state: "none" } })
        const asked = questions(muse).length
        yield* muse.restart
        yield* trackWhen(muse, settled)
        yield* muse.pass(5_000)
        expect(questions(muse)).toHaveLength(asked)
        muse.beatport.has([beatportTrack("7", { title: "Night Ferry" })])
        yield* muse.client.EditTags({ path: PATH, edits: { label: "Mine" } })
        yield* muse.pass(5_000)
        expect(questions(muse)).toHaveLength(asked)
        yield* muse.client.EditTags({ path: PATH, edits: { title: "Night Ferry" } })
        expect(yield* trackWhen(muse, (t) => t.match?.state === "matched")).toMatchObject({
          tags: { title: "Night Ferry", label: "Mine" },
        })
      }),
    ),
  )

  it.effect("a file that knows something surer asks too, unless the user has picked", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW, beatportTrack("10123", { label: "By ID" }, { durationSecs: 300 })])
        yield* enriched(muse)
        const bought = "Inbox/Beatport/10123_Oxbow.aiff"
        muse.place(bought, { freq: 440 })
        muse.emit(bought)
        const track = yield* trackWhen(muse, (t) => t.match?.by === "track ID", bought)
        expect(track.tags.label).toBe("By ID")

        const other = "Inbox/Downtify/other.mp3"
        yield* place(muse, {}, { path: other, freq: 500 })
        yield* trackWhen(muse, (t) => t.match?.state === "matched", other)
        yield* muse.client.FindMatches({ path: other, text: "oxbow" })
        yield* muse.client.ResolveMatch({ path: other, id: "101" })
        const copy = "Inbox/Beatport/10123_Other.aiff"
        muse.place(copy, { freq: 500 })
        muse.emit(copy)
        yield* trackWhen(muse, settled, copy)
        yield* muse.pass(3_000)
        expect((yield* now(muse, copy)).match).toMatchObject({ by: "you", track: { id: "101" } })
      }),
    ),
  )

  it.effect("a file that finds nothing doesn’t take another’s candidates away", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([{ ...OXBOW, durationSecs: 300 }])
        expect((yield* enriched(muse)).match?.state).toBe("pick")
        const other = "Inbox/Beatport/10999_Oxbow.aiff"
        muse.beatport.has([])
        muse.place(other, { freq: 440 })
        muse.emit(other)
        yield* until(
          muse,
          "asked by ID",
          Effect.sync(() => muse.beatport.asked.includes("id 10999")),
        )
        yield* muse.pass(3_000)
        expect((yield* now(muse)).match).toMatchObject({ state: "pick", candidates: [{ id: "101" }] })
      }),
    ),
  )

  it.effect("two files of one recording don’t keep asking in turn", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const [one, two] = ["Inbox/Beatport/10001_Oxbow.mp3", "Inbox/Beatport/10002_Oxbow.aiff"]
        yield* enriched(muse, {}, { path: one })
        yield* put(muse, two)
        yield* trackWhen(muse, (t) => settled(t) && t.match !== null, two)
        const asked = questions(muse).length
        yield* muse.pass(5_000)
        yield* muse.pass(5_000)
        expect(questions(muse)).toHaveLength(asked)
      }),
    ),
  )

  it.effect("waits while Beatport is down, and goes on by itself", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        muse.beatport.goDown(true)
        yield* muse.open
        yield* muse.beatport.signIn
        yield* place(muse, { isrc: ISRC, label: "Undertow" })
        yield* until(
          muse,
          "asked",
          Effect.sync(() => muse.beatport.asked.length > 0),
        )
        yield* muse.pass(20_000)
        expect(muse.beatport.asked).toHaveLength(1)
        expect(yield* now(muse)).toMatchObject({ lane: null, match: { state: "waiting" } })
        muse.beatport.goDown(false)
        yield* muse.pass(60_000)
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
      }),
    ),
  )

  it.effect("a track can be kept as it is while Beatport is down", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.goDown(true)
        yield* muse.open
        yield* muse.beatport.signIn
        yield* place(muse, { isrc: ISRC, label: "Undertow" })
        yield* trackWhen(muse, (t) => t.match?.state === "waiting")
        yield* muse.client.ResolveMatch({ path: PATH, id: null })
        expect(yield* trackWhen(muse, (t) => t.match?.state === "declined")).toMatchObject({ lane: "ready" })
      }),
    ),
  )

  it.effect("only the Writer does it, and the other machine sees it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const cover = yield* picture("jpeg", 1400, 1400)
        muse.beatport.cover(COVER, cover)
        muse.beatport.has([{ ...OXBOW, cover: COVER }])
        yield* enriched(muse, { isrc: ISRC }, { cover: 0 })
        yield* trackWhen(muse, (t) => t.lane === "ready")
        const asked = muse.beatport.asked.length
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        yield* muse.pass(10_000)
        expect(muse.beatport.asked).toHaveLength(asked)
        const errors = yield* Effect.all([
          Effect.flip(other.client.ResolveMatch({ path: PATH, id: null })),
          Effect.flip(other.client.FindMatches({ path: PATH, text: "x" })),
          Effect.flip(other.client.UseValue({ path: PATH, field: "label", origin: "File" })),
        ])
        expect(errors.map(({ _tag }) => _tag)).toEqual(["NotWriter", "NotWriter", "NotWriter"])
      }),
    ),
  )
})

describe("Origins", () => {
  it.effect("an exact match fills everything in, and the file only changes on approval", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        const track = yield* enriched(muse, { isrc: ISRC, genres: "Electronic", album: "Demos" })
        expect(track).toMatchObject({
          lane: "ready",
          tags: { title: "Oxbow", label: "Undertow", genres: "House", album: "Demos", catalogNumber: "UND001" },
          origins: { title: "Beatport", label: "Beatport", genres: "Beatport", album: "File", remixer: null },
          others: { genres: [{ origin: "File", value: "Electronic" }], title: [], album: [] },
        })
        expect(yield* inFile(muse)).toMatchObject({ genres: "Electronic" })
        expect(yield* muse.history).toEqual([])

        const { path } = yield* muse.client.Approve({ path: PATH })
        expect(yield* inFile(muse, path)).toMatchObject({ genres: "House", label: "Undertow", date: "2025-03-01" })
        yield* muse.client.Undo({ entry: null })
        expect(yield* inFile(muse)).toMatchObject({ genres: "Electronic" })
        expect((yield* inFile(muse)).label ?? null).toBeNull()
        expect(yield* trackWhen(muse, (t) => t.state === "read")).toMatchObject({ origins: { label: "Beatport" } })
      }),
    ),
  )

  it.effect("what Beatport said is in .muse and outlives the cache and a sign-out", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC })
        expect(muse.works().join()).toContain("Undertow")
        yield* muse.stop
        muse.remove(".muse/cache.sqlite")
        muse.beatport.has([])
        yield* muse.beatport.set({ state: "signed out" })
        yield* muse.restart
        expect(yield* trackWhen(muse, (t) => t.state === "read")).toMatchObject({
          match: { state: "matched" },
          origins: { label: "Beatport" },
        })
      }),
    ),
  )

  it.effect("the user’s edit wins, before and after a match, and is never overwritten", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        muse.beatport.goDown(true)
        yield* muse.open
        yield* muse.client.SetGenres({ genres: MY_GENRES })
        yield* muse.beatport.signIn
        yield* place(muse, { isrc: ISRC, genres: "Electronic" })
        yield* trackWhen(muse, (t) => t.match?.state === "waiting")
        yield* muse.client.EditTags({ path: PATH, edits: { label: "Mine", genres: null } })
        muse.beatport.goDown(false)
        yield* muse.pass(60_000)
        const matched = yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(matched).toMatchObject({
          tags: { label: "Mine", genres: null, catalogNumber: "UND001" },
          origins: { label: "You", genres: "You", catalogNumber: "Beatport" },
          others: { label: [{ origin: "Beatport", value: "Undertow" }] },
        })
        yield* muse.client.EditTags({ path: PATH, edits: { catalogNumber: "MINE1" } })
        const { path } = yield* muse.client.Approve({ path: PATH })
        expect(yield* inFile(muse, path)).toMatchObject({ label: "Mine", catalogNumber: "MINE1" })
      }),
    ),
  )

  it.effect("an edit made while a track is being looked up is kept, and asked about again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW, beatportTrack("7", { title: "Night Ferry" })])
        yield* muse.open
        yield* muse.beatport.signIn
        let edited = false
        muse.beatport.onAsk(
          Effect.suspend(() => {
            if (edited) return Effect.void
            edited = true
            return Effect.ignore(muse.client.EditTags({ path: PATH, edits: { title: "Night Ferry" } }))
          }),
        )
        yield* place(muse)
        const track = yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(track).toMatchObject({ match: { track: { id: "7" } }, origins: { title: "You" } })
      }),
    ),
  )

  it.effect("another Origin’s value is one command away, and going back to Beatport’s is no longer an edit", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC, genres: "Electronic" })
        const use = (origin: "Beatport" | "File" | "You") =>
          muse.client.UseValue({ path: PATH, field: "genres", origin })
        expect(yield* use("Beatport")).toBeNull()
        yield* use("File")
        expect(yield* now(muse)).toMatchObject({
          tags: { genres: "Electronic" },
          origins: { genres: "You" },
          others: { genres: [{ origin: "Beatport", value: "House" }] },
        })
        yield* use("Beatport")
        expect(yield* now(muse)).toMatchObject({ tags: { genres: "House" }, origins: { genres: "Beatport" } })
        expect(muse.works().join()).not.toContain("edits")
        expect((yield* Effect.flip(use("You")))._tag).toBe("NotReady")
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toMatchObject({ tags: { genres: "Electronic" }, origins: { genres: "You" } })
      }),
    ),
  )

  it.effect("values no file can hold are left out", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([
          beatportTrack("1", { isrc: ISRC, label: " Under\ntow ", date: "2025-02-31", album: "x".repeat(501) }),
        ])
        expect((yield* enriched(muse, { isrc: ISRC })).tags).toMatchObject({
          label: "Under tow",
          date: null,
          album: null,
        })
      }),
    ),
  )

  it.effect("a damaged record is as good as none", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC })
        yield* muse.stop
        const file = muse.abs(`.muse/works/${readdirSync(muse.abs(".muse/works"))[0]!}`)
        writeFileSync(file, readFileSync(file, "utf8").replace(/ {2}declined: false/, "  declined: perhaps"))
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(readFileSync(file, "utf8")).toContain("declined: false")
      }),
    ),
  )

  it.effect.each([
    "Techno (Peak Time / Driving)",
    "Dance / Pop",
    "Drum & Bass",
    "Trance (Raw / Deep / Hypnotic)",
    "140 / Deep Dubstep / Grime",
  ])("the real native module can write %s", (genres) =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          const tags = { title: "Oxbow (Saule Remix)", artist: "AC/DC, Noor Hask", genres, isrc: ISRC }
          yield* muse.open
          yield* muse.client.SetGenres({ genres: [genres] })
          yield* muse.beatport.signIn
          muse.beatport.has([beatportTrack("1", tags)])
          copyFileSync(new URL("../../../../crates/identity/tests/fixtures/tone.mp3", import.meta.url), muse.abs(PATH))
          yield* muse.engine.writeTags(muse.abs(PATH), { title: "Oxbow", isrc: ISRC, hasCover: false })
          yield* muse.engine.writeCover(muse.abs(PATH), "image/jpeg", yield* picture("jpeg", 800, 800))
          muse.emit(PATH)
          yield* trackWhen(muse, (t) => t.lane === "ready")
          const { path } = yield* muse.client.Approve({ path: PATH })
          expect(yield* inFile(muse, path)).toMatchObject(tags)
        }),
      { native: true },
    ),
  )
})

describe("a Pick a match card", () => {
  const four = ["1", "2", "3", "4"].map((id) =>
    beatportTrack(id, { label: `Label ${id}`, title: `Oxbow (Mix ${id})`, isrc: `GBAAA250000${id}` }),
  )
  const asked = (muse: Harness) =>
    Effect.gen(function* () {
      muse.beatport.has(four)
      return yield* enriched(muse, { title: "Oxbow (Mix 3) Live", isrc: "GBAAA2599999", label: "File" })
    })
  const pick = (muse: Harness, id: string | null) => muse.client.ResolveMatch({ path: PATH, id })

  it.effect("offers the closest three and fills nothing in", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const track = yield* asked(muse)
        expect(track).toMatchObject({ lane: "attention", missing: [], tags: { label: "File" } })
        expect(track.match).toMatchObject({ state: "pick", track: null })
        expect(track.match?.candidates).toHaveLength(3)
        expect(track.match?.candidates[0]).toEqual({
          id: "3",
          title: "Oxbow (Mix 3)",
          artist: "Noor Hask",
          label: "Label 3",
          date: "2025-03-01",
          durationSecs: 1,
        })
        expect(yield* Effect.flip(muse.client.Approve({ path: PATH }))).toMatchObject({ reason: "Pick a match first." })
      }),
    ),
  )

  it.effect("picking one fills its tags in and makes it Ready, offline and across restarts too", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* asked(muse)
        muse.beatport.goDown(true)
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.match?.state === "pick")
        yield* pick(muse, "3")
        expect(yield* now(muse)).toMatchObject({
          lane: "ready",
          match: { state: "matched", by: "you", track: { id: "3" }, candidates: [] },
          tags: { label: "Label 3" },
          origins: { label: "Beatport" },
        })
        expect((yield* muse.history)[0]).toMatchObject({ action: "match", from: PATH, to: PATH, undoable: true })
      }),
    ),
  )

  it.effect("none of them leaves the track its own tags", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* asked(muse)
        yield* pick(muse, null)
        expect(yield* now(muse)).toMatchObject({ lane: "ready", match: { state: "declined" }, tags: { label: "File" } })
        yield* muse.restart
        yield* muse.pass(5_000)
        expect(yield* trackWhen(muse, settled)).toMatchObject({ match: { state: "declined" } })
      }),
    ),
  )

  it.effect("undo asks again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const before = yield* asked(muse)
        yield* pick(muse, "1")
        expect(yield* muse.client.Undo({ entry: null })).toMatchObject({ action: "match", state: "undone" })
        expect(yield* now(muse)).toEqual(before)
        yield* pick(muse, "2")
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toEqual(before)
      }),
    ),
  )

  it.effect("a pick can’t be undone from under an approval", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* asked(muse)
        const { entry } = yield* pick(muse, "1")
        yield* muse.client.Approve({ path: PATH })
        expect((yield* Effect.flip(muse.client.Undo({ entry })))._tag).toBe("NotReady")
        yield* muse.client.Undo({ entry: null })
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.client.Undo({ entry })
        expect((yield* now(muse)).match?.state).toBe("pick")
      }),
    ),
  )

  it.effect("something that isn’t on it is refused, as is one on no card", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* asked(muse)
        expect((yield* Effect.flip(pick(muse, "999")))._tag).toBe("NotReady")
        yield* pick(muse, "1")
        expect((yield* Effect.flip(pick(muse, "2")))._tag).toBe("NotReady")
        const gone = yield* Effect.flip(muse.client.ResolveMatch({ path: "Inbox/Downtify/gone.mp3", id: null }))
        expect(gone._tag).toBe("NotReady")
      }),
    ),
  )

  it.effect("a crash leaves the pick made or not made", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* asked(muse)
        muse.crashAfterWrites(2)
        yield* Effect.forkDetach(pick(muse, "1"))
        while (!muse.hasCrashed()) yield* muse.breathe(5)
        yield* muse.recover
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(yield* muse.history).toMatchObject([{ action: "match", state: "done", undoable: true }])
        yield* muse.client.Undo({ entry: null })
        expect((yield* now(muse)).match?.state).toBe("pick")

        muse.crashAfterWrites(1)
        yield* Effect.forkDetach(pick(muse, "1"))
        while (!muse.hasCrashed()) yield* muse.breathe(5)
        yield* muse.recover
        yield* trackWhen(muse, (t) => t.match?.state === "pick")
        expect((yield* muse.history)[0]).toMatchObject({ action: "match", state: "failed" })
      }),
    ),
  )
})

describe("a No match card", () => {
  const FULL = { isrc: ISRC, label: "File" }

  it.effect("needs the user even with every Required field, and one answer settles it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const track = yield* enriched(muse, FULL)
        expect(track).toMatchObject({ lane: "attention", missing: [], match: { state: "none", candidates: [] } })
        yield* muse.client.ResolveMatch({ path: PATH, id: null })
        expect(yield* now(muse)).toMatchObject({ lane: "ready", match: { state: "declined" } })
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toEqual(track)
      }),
    ),
  )

  it.effect("an edit to something that isn’t Required doesn’t settle it", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* enriched(muse, FULL)
        yield* muse.client.EditTags({ path: PATH, edits: { genres: "House" } })
        expect(yield* now(muse)).toMatchObject({ lane: "attention", missing: [], match: { state: "none" } })
      }),
    ),
  )

  it.effect("so does filling it in by hand", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* enriched(muse, { isrc: ISRC })).toMatchObject({ missing: [{ field: "Label" }] })
        yield* muse.client.EditTags({ path: PATH, edits: { label: "Mine" } })
        expect(yield* now(muse)).toMatchObject({ lane: "ready", match: { state: "none" } })
        yield* muse.client.Approve({ path: PATH })
      }),
    ),
  )

  it.effect("a search offers what it finds, and finding nothing changes nothing", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const before = yield* enriched(muse, FULL)
        const search = (text: string) => muse.client.FindMatches({ path: PATH, text })
        expect(yield* search("nothing")).toBe(0)
        expect(yield* search("  ")).toBe(0)
        expect(yield* now(muse)).toEqual(before)
        muse.beatport.has(["1", "2", "3", "4"].map((id) => beatportTrack(id, { title: `Elsewhere ${id}` })))
        expect(yield* search(" elsewhere ")).toBe(3)
        expect(muse.beatport.asked).toContain("search elsewhere")
        yield* muse.pass(5_000)
        expect((yield* now(muse)).match).toMatchObject({ state: "pick", candidates: [{ id: "1" }, {}, {}] })
        yield* muse.client.ResolveMatch({ path: PATH, id: "2" })
        expect(yield* now(muse)).toMatchObject({ lane: "ready", tags: { title: "Elsewhere 2" } })
      }),
    ),
  )

  it.effect("a search that can’t be made says why", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* enriched(muse, FULL)
        muse.beatport.goDown(true)
        const search = Effect.flip(muse.client.FindMatches({ path: PATH, text: "x" }))
        expect(yield* search).toMatchObject({ _tag: "CatalogFailed", reason: "unreachable" })
        yield* muse.client.SignOut()
        expect(yield* search).toMatchObject({ _tag: "CatalogFailed", reason: "signed out" })
      }),
    ),
  )

  it.effect("a wrong match can be searched for again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC })
        muse.beatport.has([beatportTrack("9", { label: "Right" })])
        const before = yield* now(muse)
        const search = muse.client.FindMatches({ path: PATH, text: "oxbow" })
        yield* search
        expect((yield* now(muse)).match?.state).toBe("pick")
        yield* muse.client.ResolveMatch({ path: PATH, id: null })
        expect(yield* now(muse)).toEqual(before)
        yield* search
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toEqual(before)
        yield* search
        yield* muse.client.ResolveMatch({ path: PATH, id: "9" })
        expect((yield* now(muse)).tags.label).toBe("Right")
      }),
    ),
  )
})

describe("a match that is wrong", () => {
  it.effect("can be dropped, also offline, and undo brings it back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        const before = yield* enriched(muse, { isrc: ISRC, label: "File" })
        muse.beatport.goDown(true)
        yield* muse.client.ResolveMatch({ path: PATH, id: null })
        yield* muse.pass(3_000)
        expect(yield* now(muse)).toMatchObject({
          lane: "ready",
          tags: { label: "File" },
          match: { state: "declined", track: null },
        })
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toEqual(before)
      }),
    ),
  )

  it.effect("a search made meanwhile isn’t overwritten by what Enrichment finds", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* muse.open
        yield* muse.beatport.signIn
        let searched = false
        muse.beatport.onAsk(
          Effect.suspend(() => {
            if (searched) return Effect.void
            searched = true
            return Effect.ignore(muse.client.FindMatches({ path: PATH, text: "oxbow" }))
          }),
        )
        yield* place(muse, { isrc: ISRC })
        yield* trackWhen(muse, (t) => t.match?.state === "pick")
        yield* muse.pass(5_000)
        expect((yield* now(muse)).match?.state).toBe("pick")
      }),
    ),
  )

  it.effect("a year written by hand doesn’t lose the rest of the record", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([OXBOW])
        yield* enriched(muse, { isrc: ISRC })
        yield* muse.stop
        const file = muse.abs(`.muse/works/${readdirSync(muse.abs(".muse/works"))[0]!}`)
        writeFileSync(file, readFileSync(file, "utf8").replace("date: 2025-03-01", "date: 2019"))
        muse.beatport.has([])
        yield* muse.restart
        const track = yield* trackWhen(muse, (t) => t.state === "read")
        expect(track).toMatchObject({ match: { state: "matched" }, tags: { date: "2019" } })
      }),
    ),
  )
})

describe("a match’s cover", () => {
  const withCover = (muse: Harness, side: number, own = 0) =>
    Effect.gen(function* () {
      const bytes = yield* picture("jpeg", side, side)
      muse.beatport.cover(COVER, bytes)
      muse.beatport.has([{ ...OXBOW, cover: COVER }])
      yield* enriched(muse, { isrc: ISRC }, { cover: own })
      yield* until(
        muse,
        "cover",
        Effect.sync(() => muse.beatport.asked.includes(`cover ${COVER}`)),
      )
      yield* muse.pass(1_000)
      return bytes
    })
  const embedded = (muse: Harness, path = PATH) =>
    Effect.map(muse.engine.readCover(muse.abs(path)), (cover) => sha(cover?.bytes))

  it.effect("counts at once and is embedded on approval, and undo takes it out again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const bytes = yield* withCover(muse, 1400, 600)
        const own = yield* embedded(muse)
        expect(yield* now(muse)).toMatchObject({ lane: "ready", coverSide: 1400, coverOrigin: "Beatport" })
        expect(own).not.toBe(sha(bytes))
        const { path } = yield* muse.client.Approve({ path: PATH })
        expect(yield* embedded(muse, path)).toBe(sha(bytes))
        yield* muse.client.Undo({ entry: null })
        expect(yield* embedded(muse)).toBe(own)
        expect(yield* trackWhen(muse, (t) => t.state === "read")).toMatchObject({ coverOrigin: "Beatport" })
      }),
    ),
  )

  it.effect("is waited for, so the file’s own never goes to the Library instead", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const bytes = yield* picture("jpeg", 1400, 1400)
        muse.beatport.cover(COVER, bytes)
        muse.beatport.has([{ ...OXBOW, cover: COVER }])
        yield* muse.open
        yield* muse.beatport.signIn
        muse.beatport.coversDown(true)
        yield* place(muse, { isrc: ISRC, label: "File" })
        const waiting = yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(waiting).toMatchObject({ lane: null, coverOrigin: "File" })
        expect((yield* Effect.flip(muse.client.Approve({ path: PATH })))._tag).toBe("NotReady")
        muse.beatport.coversDown(false)
        yield* muse.pass(60_000)
        expect(yield* trackWhen(muse, (t) => t.lane === "ready")).toMatchObject({ coverOrigin: "Beatport" })
      }),
    ),
  )

  it.effect("makes a track without one Ready, and shows", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* withCover(muse, 1400)
        expect(yield* now(muse)).toMatchObject({ lane: "ready", missing: [] })
        expect((yield* muse.client.GetCover({ path: PATH, size: "small" }))?.mime).toBe("image/jpeg")
        yield* muse.client.Approve({ path: PATH })
        expect(files(muse)).toEqual(["Library/Noor Hask - Oxbow.mp3"])
      }),
    ),
  )

  it.effect("never replaces one the user chose, until that is undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const bytes = yield* withCover(muse, 1400, 600)
        const mine = yield* picture("jpeg", 700, 700)
        yield* muse.client.SetCover({ path: PATH, image: mine })
        expect(yield* now(muse)).toMatchObject({ coverSide: 700, coverOrigin: "You" })
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.pass(2_000)
        const { path } = yield* muse.client.Approve({ path: PATH })
        expect(yield* embedded(muse, path)).toBe(sha(mine))
        yield* muse.client.Undo({ entry: null })
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.client.Undo({ entry: null })
        expect(yield* now(muse)).toMatchObject({ coverSide: 1400, coverOrigin: "Beatport" })
        yield* muse.client.Approve({ path: PATH })
        expect(yield* embedded(muse, path)).toBe(sha(bytes))
      }),
    ),
  )

  it.effect.each([
    ["too small", 300],
    ["gone", null],
    ["not a picture", 0],
  ] as const)("one that is %s is left alone, and not asked for again", ([, side]) =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([{ ...OXBOW, cover: COVER }])
        if (side !== null) {
          muse.beatport.cover(COVER, side ? yield* picture("jpeg", side, side) : new TextEncoder().encode("<html>"))
        }
        yield* enriched(muse, { isrc: ISRC })
        yield* muse.pass(5_000)
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.pass(5_000)
        expect(yield* now(muse)).toMatchObject({ lane: "ready", coverSide: 800, coverOrigin: "File" })
        expect(muse.beatport.asked.filter((question) => question.startsWith("cover"))).toHaveLength(1)
      }),
    ),
  )

  it.effect("without the cache it is downloaded again; while it can’t be, nothing is approved", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const bytes = yield* withCover(muse, 1400)
        yield* muse.stop
        muse.remove(".muse/cache.sqlite")
        muse.beatport.goDown(true)
        yield* muse.restart
        yield* trackWhen(muse, (t) => t.lane === "ready")
        expect(yield* Effect.flip(muse.client.Approve({ path: PATH }))).toMatchObject({ _tag: "NotReady" })
        muse.beatport.goDown(false)
        const { path } = yield* muse.client.Approve({ path: PATH })
        expect(yield* embedded(muse, path)).toBe(sha(bytes))
      }),
    ),
  )
})
