import { Effect, Option, Queue, Stream, SubscriptionRef } from "effect"
import type { BeatportStatus, EnrichmentMode, EnrichmentStatus, InboxTrack, SpotifyStatus } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { NO_RECORD, recordedTrack, withAsked } from "./catalog-record.ts"
import { inspectCover, normaliseCover } from "./cover.ts"
import { type Enriching, isEnriched, isOnSpotify } from "./enrichment-rules.ts"
import type { Inbox } from "./inbox.ts"
import { findMatch, findSpotifyMatch, isSpotifyUnasked, isSurer, isUnasked, keyOf, spotifyKeyOf } from "./matching.ts"
import type { Beatport, Spotify } from "./ports.ts"
import type { Processing } from "./processing.ts"
import type { Role } from "./role.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"

/** Arrivals come in bursts; one look covers them all. */
const PAUSE_MILLIS = 500

/** How long to leave a catalog alone that can't be reached. */
const RETRY_MILLIS = 60_000

/** Which catalogs tracks are enriched from. After a sign-in that ran out they wait, rather than go without. */
export const isEnriching = (role: Role, beatport: BeatportStatus, spotify: SpotifyStatus): Enriching => ({
  beatport: role === "writer" && beatport.state !== "signed out",
  spotify: role === "writer" && spotify.state !== "not connected",
})

/**
 * Looks tracks up on Beatport in the background, and Downtify tracks on Spotify before that (#64), one at a time, and keeps what it says beside the
 * Work. The files themselves only change on approval. When it does so depends on the vault's mode:
 * as tracks arrive, when the user opens the Inbox, or only when the user asks (#63).
 */
export const openEnrichment = (
  role: Role,
  tracks: Tracks,
  inbox: Inbox,
  processing: Processing,
  beatport: Beatport["Service"],
  spotify: Spotify["Service"],
  mode: SubscriptionRef.SubscriptionRef<EnrichmentMode>,
) =>
  Effect.gen(function* () {
    /** Tracks the user asked to be enriched that haven't been yet. Only used when not automatic. */
    const wanted = new Set<string>()

    /** Every track in the Inbox, read or not. */
    const everyTrack = Effect.map(
      Stream.runHead(inbox.changes),
      Option.getOrElse((): readonly InboxTrack[] => []),
    )

    const status = yield* SubscriptionRef.make<EnrichmentStatus>({
      mode: yield* SubscriptionRef.get(mode),
      waiting: [],
    })
    const publish = Effect.gen(function* () {
      const now = yield* SubscriptionRef.get(mode)
      const waiting =
        now === "automatic"
          ? []
          : (yield* everyTrack)
              .filter(
                ({ path, state, match, spotify }) =>
                  state === "read" && (match?.state === "waiting" || spotify?.state === "waiting") && !wanted.has(path),
              )
              .map(({ path }) => path)
      const next: EnrichmentStatus = { mode: now, waiting }
      if (!Bun.deepEquals(yield* SubscriptionRef.get(status), next)) yield* SubscriptionRef.set(status, next)
    })
    yield* Stream.merge(
      Stream.map(inbox.changes, () => undefined),
      SubscriptionRef.changes(mode),
    ).pipe(
      Stream.runForEach(() => publish),
      Effect.forkScoped,
    )

    if (role === "reader") {
      return { status, ask: (_: "all" | readonly string[]) => Effect.void, opened: Effect.void }
    }

    /** By the track ID a downloader left in the file, or the ISRC. Spotify's tags go below Beatport's. */
    const askSpotify = Effect.fnUntraced(function* (track: InboxTrack, read: CachedRead) {
      const { work } = yield* inbox.seeNow(read, track.source)
      const query = inbox.spotifyQueryOf(read, work)
      if (!isSpotifyUnasked(query, work.spotify ?? NO_RECORD)) return
      const key = spotifyKeyOf(query)
      const found = yield* findSpotifyMatch(spotify, query, read.tags.album)
      yield* processing.recordMatch(read, "spotify", key, (now) => {
        if (!isSpotifyUnasked(query, now)) return null
        // As sure as the match there was, or surer: its answer replaces it, even when that is none.
        const match = found.match && { ...recordedTrack(found.match), by: found.by }
        return { ...now, asked: withAsked(now.asked, key), match }
      })
    })

    const askBeatport = Effect.fnUntraced(function* (track: InboxTrack, read: CachedRead) {
      const { work, track: seen } = yield* inbox.seeNow(read, track.source)
      // What Spotify says is part of the question.
      if (seen.spotify?.state === "waiting") return
      const query = inbox.queryOf(read, track.source, work)
      if (!isUnasked(query, work.beatport ?? NO_RECORD)) return
      const key = keyOf(query)
      const found = yield* findMatch(beatport, query, read.tags.album)
      yield* processing.recordMatch(read, "beatport", key, (now) => {
        if (!isUnasked(query, now)) return null
        const asked = withAsked(now.asked, key)
        if (found.match && isSurer(found.by, now.match?.by ?? null)) {
          return { ...now, asked, match: { ...recordedTrack(found.match), by: found.by }, candidates: [] }
        }
        // Another file of the Work may have found some.
        const isBetter = !now.match && !found.match && found.candidates.length > 0
        return { ...now, asked, candidates: isBetter ? found.candidates.map(recordedTrack) : now.candidates }
      })
    })

    /** Downloads a match's cover, to see what it is. */
    const fetchCover = Effect.fnUntraced(function* (track: InboxTrack, read: CachedRead) {
      const { work } = yield* inbox.seeNow(read, track.source)
      const url = work.beatport?.match?.cover
      if (!url || work.ownCovers.includes(formatFromPath(read.path))) return
      const isSeen = work.beatport?.cover?.url === url
      if (isSeen && (work.beatport?.cover?.side === null || (yield* tracks.hasCover(url)))) return
      const bytes = yield* beatport.cover(url)
      const side = bytes
        ? yield* normaliseCover(bytes).pipe(
            Effect.andThen(inspectCover(bytes)),
            Effect.map(({ width, height }) => Math.min(width, height)),
            Effect.catch(() => Effect.succeed(null)),
          )
        : null
      if (bytes && side !== null) yield* tracks.keepCover(url, bytes)
      const key = keyOf(inbox.queryOf(read, track.source, work))
      yield* processing.recordMatch(read, "beatport", key, (now) =>
        now.match?.cover === url ? { ...now, cover: { url, side } } : null,
      )
    })

    /** Tracks that couldn't be asked about. They go last, so one that never can be doesn't hold up the rest. */
    const failed = new Set<string>()

    /** Tracks with nothing left to ask, as they were shown then. A track that changes is shown anew. */
    const settled = new WeakSet<InboxTrack>()

    /** Forgets what was asked for that has gone, or can never be enriched. */
    const tidy = Effect.gen(function* () {
      const now = new Map((yield* everyTrack).map((track) => [track.path, track]))
      for (const path of wanted) {
        const track = now.get(path)
        if (!track || track.state === "unplayable" || settled.has(track)) wanted.delete(path)
      }
    })

    /** Which catalogs can be asked now. */
    const reachable = Effect.gen(function* () {
      const fromBeatport = (yield* SubscriptionRef.get(beatport.status)).state === "signed in"
      const fromSpotify = (yield* SubscriptionRef.get(spotify.status)).state === "connected"
      return { beatport: fromBeatport, spotify: fromSpotify }
    })

    const sweep = Effect.gen(function* () {
      const isAutomatic = (yield* SubscriptionRef.get(mode)) === "automatic"
      const can = yield* reachable
      yield* tidy
      yield* publish
      const isAskable = (source: InboxTrack["source"]) =>
        (can.beatport && isEnriched(source)) || (can.spotify && isOnSpotify(source))
      const list = (yield* inbox.list).filter(
        ({ track, read }) =>
          isAskable(track.source) &&
          read.identity !== "" &&
          !settled.has(track) &&
          (isAutomatic || wanted.has(track.path)),
      )
      const isLater = ({ track }: (typeof list)[number]) => (failed.has(track.path) ? 1 : 0)
      for (const { track, read } of list.toSorted((a, b) => isLater(a) - isLater(b))) {
        const fromSpotify = can.spotify && isOnSpotify(track.source) ? askSpotify(track, read) : Effect.void
        const fromBeatport = can.beatport
          ? Effect.andThen(askBeatport(track, read), fetchCover(track, read))
          : Effect.void
        // A catalog that couldn't be asked will be once it can, without the track having changed.
        const isWhole = (can.spotify || !isOnSpotify(track.source)) && can.beatport
        yield* Effect.andThen(fromSpotify, fromBeatport).pipe(
          Effect.tap(() =>
            Effect.andThen(
              Effect.sync(() => {
                if (!isWhole) return
                settled.add(track)
                wanted.delete(track.path)
              }),
              publish,
            ),
          ),
          Effect.catchTag(["ChangeFailed", "FileIoFailed"], (error) =>
            Effect.logWarning(`Enrichment of ${track.path}`, error),
          ),
          Effect.tapErrorTag("CatalogUnreachable", () => Effect.sync(() => failed.add(track.path))),
        )
      }
    })

    const wake = yield* Queue.sliding<void>(1)
    yield* Stream.mergeAll(
      [
        Stream.map(inbox.changes, () => undefined),
        Stream.map(SubscriptionRef.changes(beatport.status), () => undefined),
        Stream.map(SubscriptionRef.changes(spotify.status), () => undefined),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.runForEach(() => Queue.offer(wake, undefined)),
      Effect.forkScoped,
    )
    yield* SubscriptionRef.changes(mode).pipe(
      Stream.runForEach((now) =>
        Effect.gen(function* () {
          // Every track is enriched now, whether asked for or not.
          if (now === "automatic") wanted.clear()
          yield* publish
          yield* Queue.offer(wake, undefined)
        }),
      ),
      Effect.forkScoped,
    )

    /** Enriches these tracks, or every one in the Inbox, whatever the mode. */
    const ask = Effect.fnUntraced(function* (paths: "all" | readonly string[]) {
      if ((yield* SubscriptionRef.get(mode)) !== "automatic") {
        const asked =
          paths === "all"
            ? (yield* everyTrack)
                .filter((track) => isEnriched(track.source) && track.state !== "unplayable" && !settled.has(track))
                .map(({ path }) => path)
            : paths
        for (const path of asked) wanted.add(path)
        yield* publish
      }
      yield* Queue.offer(wake, undefined)
    })

    yield* Queue.take(wake).pipe(
      Effect.andThen(reachable),
      Effect.flatMap((can) => (can.beatport || can.spotify ? sweep : Effect.void)),
      Effect.as(PAUSE_MILLIS),
      Effect.catchTag("CatalogUnreachable", () => Effect.as(Queue.offer(wake, undefined), RETRY_MILLIS)),
      Effect.catchTag(["CatalogSignedOut", "NotWriter"], () => Effect.succeed(PAUSE_MILLIS)),
      Effect.tapCause((cause) => Effect.logWarning("Enrichment", cause)),
      Effect.catchCause(() => Effect.succeed(RETRY_MILLIS)),
      Effect.flatMap(Effect.sleep),
      Effect.forever,
      Effect.forkScoped,
    )

    return {
      status,
      ask,
      /** The user has opened the Inbox. */
      opened: Effect.flatMap(SubscriptionRef.get(mode), (now) => (now === "on open" ? ask("all") : Effect.void)),
    }
  })

export type Enrichment = Effect.Success<ReturnType<typeof openEnrichment>>
