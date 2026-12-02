import { Effect, Queue, Stream, SubscriptionRef } from "effect"
import type { BeatportStatus, InboxTrack } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { NO_RECORD, recordedTrack, withAsked } from "./catalog-record.ts"
import { inspectCover, normaliseCover } from "./cover.ts"
import { isEnriched } from "./enrichment-rules.ts"
import type { Inbox } from "./inbox.ts"
import { findMatch, isSurer, isUnasked, keyOf } from "./matching.ts"
import type { Beatport } from "./ports.ts"
import type { Processing } from "./processing.ts"
import type { Role } from "./role.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"

/** Arrivals come in bursts; one look covers them all. */
const PAUSE_MILLIS = 500

/** How long to leave a catalog alone that can't be reached. */
const RETRY_MILLIS = 60_000

/** Whether tracks are enriched. After a sign-in that ran out they wait, rather than go without. */
export const isEnriching = (role: Role, status: BeatportStatus): boolean =>
  role === "writer" && status.state !== "signed out"

/**
 * Looks tracks up on Beatport in the background, one at a time, and keeps what it says beside the
 * Work. The files themselves only change on approval.
 */
export const openEnrichment = (
  role: Role,
  tracks: Tracks,
  inbox: Inbox,
  processing: Processing,
  beatport: Beatport["Service"],
) =>
  Effect.gen(function* () {
    if (role === "reader") return

    const enrich = Effect.fnUntraced(function* (track: InboxTrack, read: CachedRead) {
      const { work } = yield* inbox.seeNow(read, track.source)
      const query = inbox.queryOf(read, track.source, work)
      if (!isUnasked(query, work.beatport ?? NO_RECORD)) return
      const key = keyOf(query)
      const found = yield* findMatch(beatport, query, read.tags.album)
      yield* processing.recordMatch(read, key, (now) => {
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
      yield* processing.recordMatch(read, key, (now) =>
        now.match?.cover === url ? { ...now, cover: { url, side } } : null,
      )
    })

    /** Tracks that couldn't be asked about. They go last, so one that never can be doesn't hold up the rest. */
    const failed = new Set<string>()

    /** Tracks with nothing left to ask, as they were shown then. A track that changes is shown anew. */
    const settled = new WeakSet<InboxTrack>()

    const sweep = Effect.gen(function* () {
      const list = (yield* inbox.list).filter(
        ({ track, read }) => isEnriched(track.source) && read.identity !== "" && !settled.has(track),
      )
      const isLater = ({ track }: (typeof list)[number]) => (failed.has(track.path) ? 1 : 0)
      for (const { track, read } of list.toSorted((a, b) => isLater(a) - isLater(b))) {
        yield* Effect.andThen(enrich(track, read), fetchCover(track, read)).pipe(
          Effect.tap(() => Effect.sync(() => settled.add(track))),
          Effect.catchTag(["ChangeFailed", "FileIoFailed"], (error) =>
            Effect.logWarning(`Enrichment of ${track.path}`, error),
          ),
          Effect.tapErrorTag("CatalogUnreachable", () => Effect.sync(() => failed.add(track.path))),
        )
      }
    })

    const wake = yield* Queue.sliding<void>(1)
    yield* Stream.merge(inbox.changes, SubscriptionRef.changes(beatport.status)).pipe(
      Stream.runForEach(() => Queue.offer(wake, undefined)),
      Effect.forkScoped,
    )
    yield* Queue.take(wake).pipe(
      Effect.andThen(SubscriptionRef.get(beatport.status)),
      Effect.flatMap(({ state }) => (state === "signed in" ? sweep : Effect.void)),
      Effect.as(PAUSE_MILLIS),
      Effect.catchTag("CatalogUnreachable", () => Effect.as(Queue.offer(wake, undefined), RETRY_MILLIS)),
      Effect.catchTag(["CatalogSignedOut", "NotWriter"], () => Effect.succeed(PAUSE_MILLIS)),
      Effect.tapCause((cause) => Effect.logWarning("Enrichment", cause)),
      Effect.catchCause(() => Effect.succeed(RETRY_MILLIS)),
      Effect.flatMap(Effect.sleep),
      Effect.forever,
      Effect.forkScoped,
    )
  })
