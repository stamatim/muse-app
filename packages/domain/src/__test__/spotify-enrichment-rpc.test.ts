import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { InboxState, TagEdits } from "@muse/contract"

import type { CatalogTrack } from "../ports.ts"
import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const PATH = "Inbox/Downtify/Noor Hask - Oxbow.mp3"
const ISRC = "GBAAA2500001"
const SPOTIFY_ID = "4uLU6hMCjMI75M1A2tKUQC"
const LINK = `https://open.spotify.com/track/${SPOTIFY_ID}`

type Track = InboxState["tracks"][number]

/** The fake native module says every file is a second long. */
const catalogTrack = (id: string, tags: TagEdits): CatalogTrack => ({
  id,
  title: tags.title ?? "",
  artists: (tags.artist ?? "").split(", "),
  remixers: [],
  durationSecs: 1,
  tags,
  cover: null,
})

/** What Spotify has: no label, as an app in Development Mode gets none. */
const ON_SPOTIFY = catalogTrack(SPOTIFY_ID, {
  title: "Oxbow (Extended Mix)",
  artist: "Noor Hask",
  albumArtist: "Noor Hask",
  album: "Oxbow EP",
  date: "2025-03-01",
  isrc: ISRC,
  label: null,
})

const ON_BEATPORT = catalogTrack("101", {
  title: "Oxbow (Original Mix)",
  artist: "Noor Hask",
  label: "Undertow",
  genres: "House",
  isrc: ISRC,
  catalogNumber: "UND001",
})

/** A Downtify MP3 as spotDL leaves it: its own cover, and where it came from on Spotify. */
const place = (muse: Harness, tags: Partial<AudioTags> = {}, path = PATH) =>
  Effect.gen(function* () {
    muse.place(path, { freq: 440 })
    yield* muse.engine.writeTags(muse.abs(path), {
      title: "Oxbow - Extended Mix",
      artist: "Noor Hask",
      hasCover: true,
      ...tags,
    })
    yield* muse.engine.writeCover(muse.abs(path), "image/jpeg", yield* picture("jpeg", 640, 640))
    muse.emit(path)
  })

const trackWhen = (muse: Harness, check: (track: Track) => boolean, path = PATH) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const now = (muse: Harness, path = PATH) =>
  Effect.map(muse.currentInbox, (s) => s.tracks.find((track) => track.path === path)!)

const isSettled = (track: Track) => track.state === "read" && track.lane !== null && track.spotify?.state !== "waiting"

/** A vault with both catalogs, and one Downtify file in it that has been looked up. */
const enriched = (muse: Harness, tags: Partial<AudioTags> = {}) =>
  Effect.gen(function* () {
    yield* muse.open
    yield* muse.beatport.signIn
    yield* muse.spotify.connect
    yield* place(muse, tags)
    return yield* trackWhen(muse, isSettled)
  })

const beatportQuestions = (muse: Harness) => muse.beatport.asked.filter((question) => !question.startsWith("cover"))

describe("connecting Spotify", () => {
  it.effect("is shown, and a secret Spotify doesn’t take is refused", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const first = () =>
          Effect.map(Stream.runHead(muse.client.WatchSpotify()), (status) => status._tag === "Some" && status.value)
        expect(yield* first()).toMatchObject({ state: "not connected" })
        const wrong = yield* Effect.flip(muse.client.ConnectSpotify({ clientId: "my-app", secret: "wrong" }))
        expect(wrong).toMatchObject({ _tag: "SignInFailed", reason: "wrong login" })
        yield* muse.spotify.connect
        expect(yield* first()).toMatchObject({ state: "connected", clientId: "my-app" })
        yield* muse.client.DisconnectSpotify()
        expect(yield* first()).toMatchObject({ state: "not connected" })
      }),
    ),
  )
})

describe("looking a Downtify track up on Spotify", () => {
  it.effect("goes by the track ID spotDL left in the file, before Beatport, which is asked by Spotify’s ISRC", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        const track = yield* enriched(muse, { links: [LINK] })
        expect(muse.spotify.asked).toEqual([`id ${SPOTIFY_ID}`])
        expect(beatportQuestions(muse)).toEqual([`isrc ${ISRC}`])
        expect(track).toMatchObject({
          spotify: { state: "matched", by: "track ID", track: { id: SPOTIFY_ID } },
          match: { state: "matched", by: "ISRC" },
          lane: "ready",
        })
      }),
    ),
  )

  it.effect("goes by the file’s ISRC when it has no track ID", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        const track = yield* enriched(muse, { isrc: ISRC })
        expect(muse.spotify.asked).toEqual([`isrc ${ISRC}`])
        expect(track.spotify).toMatchObject({ state: "matched", by: "ISRC" })
      }),
    ),
  )

  it.effect("isn’t asked about anything but a Downtify track", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        const path = "Inbox/Beatport/oxbow.mp3"
        yield* muse.open
        yield* muse.beatport.signIn
        yield* muse.spotify.connect
        yield* place(muse, { links: [LINK], isrc: ISRC }, path)
        const track = yield* trackWhen(muse, (t) => t.match?.state === "matched", path)
        expect(track.spotify).toBeNull()
        expect(muse.spotify.asked).toEqual([])
      }),
    ),
  )

  it.effect("without Spotify connected, Beatport is asked straight away", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.beatport.has([ON_BEATPORT])
        yield* muse.open
        yield* muse.beatport.signIn
        yield* place(muse, { links: [LINK], isrc: ISRC })
        const track = yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(track.spotify).toBeNull()
        expect(muse.spotify.asked).toEqual([])
      }),
    ),
  )

  it.effect("a track waits while Spotify can’t be reached, and Beatport isn’t asked meanwhile", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        muse.spotify.goDown(true)
        yield* muse.open
        yield* muse.beatport.signIn
        yield* muse.spotify.connect
        yield* place(muse, { links: [LINK] })
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.pass(5_000)
        expect(yield* now(muse)).toMatchObject({ lane: null, spotify: { state: "waiting" } })
        expect(beatportQuestions(muse)).toEqual([])
        expect((yield* Effect.flip(muse.client.Approve({ path: PATH })))._tag).toBe("NotReady")
        muse.spotify.goDown(false)
        yield* muse.pass(60_000)
        yield* trackWhen(muse, (t) => t.spotify?.state === "matched" && t.match?.state === "matched")
      }),
    ),
  )

  it.effect("a track waits while Spotify turns the app down, until it is connected again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        yield* muse.spotify.set({ state: "refused", clientId: "my-app" })
        yield* muse.open
        yield* muse.beatport.signIn
        yield* place(muse, { links: [LINK] })
        yield* trackWhen(muse, (t) => t.state === "read")
        yield* muse.pass(5_000)
        expect(yield* now(muse)).toMatchObject({ lane: null, spotify: { state: "waiting" } })
        expect(beatportQuestions(muse)).toEqual([])
        yield* muse.spotify.connect
        yield* trackWhen(muse, (t) => t.spotify?.state === "matched" && t.match?.state === "matched")
        expect(beatportQuestions(muse)).toEqual([`isrc ${ISRC}`])
      }),
    ),
  )

  it.effect("is asked again when the user corrects the ISRC, and a match that no longer answers goes", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const wrong = catalogTrack("1vCWHaC5f2uS3yhpwWbIA6", {
          title: "Something Else",
          album: "Wrong EP",
          isrc: "GBAAA2599999",
        })
        muse.spotify.has([ON_SPOTIFY, wrong])
        const before = yield* enriched(muse, { isrc: "GBAAA2599999", label: "Undertow" })
        expect(before.tags.album).toBe("Wrong EP")
        yield* muse.client.EditTags({ path: PATH, edits: { isrc: ISRC } })
        const fixed = yield* trackWhen(muse, (t) => t.tags.album === "Oxbow EP")
        expect(fixed.spotify).toMatchObject({ state: "matched", by: "ISRC", track: { id: SPOTIFY_ID } })
        yield* muse.client.EditTags({ path: PATH, edits: { isrc: "XXAAA0000000" } })
        const gone = yield* trackWhen(muse, (t) => t.spotify?.state === "none")
        expect(gone.tags.album).toBeNull()
        expect(muse.spotify.asked).toEqual(["isrc GBAAA2599999", `isrc ${ISRC}`, "isrc XXAAA0000000"])
      }),
    ),
  )

  it.effect("is remembered beside the Work, so a restart doesn’t ask again", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        yield* enriched(muse, { links: [LINK] })
        expect(muse.works().join("\n")).toContain(`spotify:`)
        yield* muse.restart
        yield* muse.open
        yield* trackWhen(muse, (t) => t.spotify?.state === "matched")
        yield* muse.pass(5_000)
        expect(muse.spotify.asked).toEqual([`id ${SPOTIFY_ID}`])
      }),
    ),
  )
})

describe("Spotify’s values", () => {
  it.effect("fill what Beatport lacks, and say so", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        const track = yield* enriched(muse, { links: [LINK] })
        expect(track.tags).toMatchObject({ album: "Oxbow EP", albumArtist: "Noor Hask", date: "2025-03-01" })
        expect(track.origins).toMatchObject({ album: "Spotify", albumArtist: "Spotify", date: "Spotify" })
      }),
    ),
  )

  it.effect("lose to Beatport’s, which they are offered beside", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        muse.beatport.has([ON_BEATPORT])
        const track = yield* enriched(muse, { links: [LINK] })
        expect(track.tags.title).toBe("Oxbow (Original Mix)")
        expect(track.origins.title).toBe("Beatport")
        expect(track.others.title).toContainEqual({ origin: "Spotify", value: "Oxbow (Extended Mix)" })
      }),
    ),
  )

  it.effect("lose to the user’s edits, and win over the file’s", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        const track = yield* enriched(muse, { links: [LINK], album: "Downloads" })
        expect(track.tags.album).toBe("Oxbow EP")
        expect(track.others.album).toContainEqual({ origin: "File", value: "Downloads" })
        yield* muse.client.EditTags({ path: PATH, edits: { album: "Mine" } })
        const edited = yield* trackWhen(muse, (t) => t.tags.album === "Mine")
        expect(edited.origins.album).toBe("You")
        expect(edited.others.album).toContainEqual({ origin: "Spotify", value: "Oxbow EP" })
      }),
    ),
  )

  it.effect("are written into the file on approval", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        yield* enriched(muse, { links: [LINK], label: "Undertow" })
        const { path } = yield* muse.client.Approve({ path: PATH })
        const tags = yield* muse.engine.readTags(muse.abs(path))
        expect(tags).toMatchObject({ album: "Oxbow EP", isrc: ISRC, title: "Oxbow (Extended Mix)" })
      }),
    ),
  )
})

describe("a Downtify track Beatport has no match for", () => {
  it.effect("is Ready with Spotify’s match when no Required field is missing", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        // spotDL keeps the label it was given as the publisher.
        const track = yield* enriched(muse, { links: [LINK], label: "Undertow" })
        expect(track).toMatchObject({
          match: { state: "none" },
          spotify: { state: "matched" },
          lane: "ready",
          missing: [],
          tags: { isrc: ISRC, label: "Undertow" },
        })
      }),
    ),
  )

  it.effect("is a Missing field card with Spotify’s match when a Required field is still missing", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.spotify.has([ON_SPOTIFY])
        const track = yield* enriched(muse, { links: [LINK] })
        expect(track).toMatchObject({ lane: "attention", missing: [{ field: "Label", reason: "missing" }] })
      }),
    ),
  )

  it.effect("is a No match card when Spotify has none either", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const track = yield* enriched(muse, { links: [LINK], label: "Undertow", isrc: ISRC })
        expect(track).toMatchObject({ match: { state: "none" }, spotify: { state: "none" }, lane: "attention" })
      }),
    ),
  )
})
