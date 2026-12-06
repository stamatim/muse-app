import { Effect, Queue, Stream, SubscriptionRef } from "effect"
import { basename } from "node:path"
import type {
  ColdReason,
  ColdTrack,
  InboxKeeper,
  InboxTrack,
  Keeper,
  LibraryTrack,
  VersionCandidate,
} from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { type Inbox, isConverted } from "./inbox.ts"
import { COLD_FOLDERS, type Processing } from "./processing.ts"
import type { Rekordbox } from "./rekordbox.ts"
import type { Role } from "./role.ts"
import type { Stored } from "./stored.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"
import type { Vault } from "./vault.ts"
import { bestOf, formatRank, type Works } from "./works.ts"

/** Changes come in bursts; one look covers them all. */
const PAUSE_MILLIS = 500

const reasonOf = (path: string): ColdReason | null => {
  const folder = path.split("/")[1]
  return (Object.keys(COLD_FOLDERS) as ColdReason[]).find((reason) => COLD_FOLDERS[reason] === folder) ?? null
}

const keeperOf = (copies: readonly CachedRead[]): Keeper | null => {
  const best = bestOf(copies)
  return best && { path: best.path, format: best.format }
}

/**
 * The track with its Keeper, and the old Version it may replace. One that rekordbox may have turns Ready into a
 * question, and so does a Version the user hasn't said yes or no to.
 */
export const besideKeeper = (
  track: InboxTrack,
  keeper: InboxKeeper | null,
  version: VersionCandidate | null = null,
): InboxTrack => {
  if (version) return { ...track, keeper, version, lane: track.lane && "attention" }
  const isAsking =
    track.lane === "ready" && (keeper?.rekordbox.state === "imported" || keeper?.rekordbox.state === "unknown")
  if (!keeper || !isAsking) return { ...track, keeper }
  const format = isConverted(track.source, track.format) ? "aiff" : track.format
  const isBetter = formatRank(format) > formatRank(keeper.format)
  return { ...track, keeper, lane: "attention", swap: isBetter ? "upgrade" : "replace" }
}

/** Finds every file's Keeper and, on the Writer, makes the moves that need no one's say-so. */
export const openDuplicates = (
  vault: Vault,
  role: Role,
  tracks: Tracks,
  stored: Stored,
  inbox: Inbox,
  works: Works,
  processing: Processing,
  rekordbox: Rekordbox,
) =>
  Effect.gen(function* () {
    const keepers = yield* SubscriptionRef.make<ReadonlyMap<string, InboxKeeper>>(new Map())
    const versions = yield* SubscriptionRef.make<ReadonlyMap<string, VersionCandidate>>(new Map())
    const cold = yield* SubscriptionRef.make<readonly ColdTrack[]>([])
    const library = yield* SubscriptionRef.make<readonly LibraryTrack[]>([])
    const libraryLeft = yield* SubscriptionRef.make<number | null>(null)
    /** Moves that failed, to the revision they failed for. Not tried again until the file changes. */
    const failed = new Map<string, string>()

    /** The page is sent everything after every change, so only real ones count. */
    const show = <A>(ref: SubscriptionRef.SubscriptionRef<A>, next: A) =>
      Effect.flatMap(SubscriptionRef.get(ref), (now) =>
        Bun.deepEquals(now, next) ? Effect.void : SubscriptionRef.set(ref, next),
      )

    const move = (track: InboxTrack) =>
      processing.resolve(track.path).pipe(
        Effect.catchTag(["NotReady", "NotWriter"], () => Effect.void),
        Effect.catch((error) => {
          failed.set(track.path, track.revision)
          return Effect.logWarning(`Duplicate ${track.path}`, error)
        }),
      )

    const coldTrack = (path: string, read: CachedRead | undefined, keeper: Keeper | null): ColdTrack => ({
      path,
      fileName: basename(path),
      reason: reasonOf(path),
      read: read !== undefined,
      title: read?.tags.title ?? null,
      artist: read?.tags.artist ?? null,
      format: read?.format ?? formatFromPath(path),
      durationSecs: read?.playable ? read.durationSecs : null,
      keeper,
    })

    const sweep = Effect.gen(function* () {
      yield* show(libraryLeft, stored.libraryLeft())
      const list = yield* inbox.list
      const inLibrary = works.inLibrary()
      const found = new Map<string, InboxKeeper>()
      const asked = new Map<string, VersionCandidate>()
      for (const seen of list) {
        const { track } = seen
        const copies = yield* processing.copiesOf(seen).pipe(
          Effect.tapError((error) => Effect.logWarning(`Versions of ${track.path}`, error)),
          Effect.catch(() => inLibrary(seen.read)),
        )
        const keeper = yield* processing.keeperOf(copies)
        if (keeper) found.set(track.path, keeper)
        const { suggested } = yield* processing
          .versionsOf(seen)
          .pipe(Effect.catch(() => Effect.succeed({ suggested: null })))
        if (suggested) {
          const { path, format, tags } = suggested
          asked.set(track.path, { path, format, title: tags.title, artist: tags.artist })
        }
      }
      yield* show(keepers, found)
      yield* show(versions, asked)

      const inRoom = [...tracks.reads.values()].filter(({ path }) => path.startsWith(`${basename(vault.library)}/`))
      const shelved = yield* Effect.forEach(inRoom, (read) =>
        Effect.map(rekordbox.useOf([tracks.placeOf(read)]), (use): LibraryTrack => ({
          path: read.path,
          fileName: basename(read.path),
          title: read.tags.title,
          artist: read.tags.artist,
          label: read.tags.label,
          catalogNumber: read.tags.catalogNumber,
          format: read.format,
          durationSecs: read.playable ? read.durationSecs : null,
          rekordbox: use,
        })),
      )
      yield* show(
        library,
        shelved.sort((a, b) => (a.path < b.path ? -1 : 1)),
      )

      const prefix = `${basename(vault.coldStorage)}/`
      const inCold = [...tracks.reads.values()].filter(({ path }) => path.startsWith(prefix))
      const entries = yield* Effect.forEach(inCold, (read) =>
        Effect.map(inLibrary(read), (copies) => coldTrack(read.path, read, keeperOf(copies))),
      )
      const unread = stored.unreadInColdStorage().map((path) => coldTrack(path, undefined, null))
      yield* show(
        cold,
        [...entries, ...unread].sort((a, b) => (a.path < b.path ? -1 : 1)),
      )

      if (role === "reader") return
      const inInbox = works.inInbox()
      for (const { track, read } of list) {
        if (failed.get(track.path) === track.revision) continue
        const hasTwin = found.has(track.path) || (yield* inInbox(read)).some(({ format }) => format === read.format)
        if (hasTwin) yield* move(track)
      }
    })

    const wake = yield* Queue.sliding<void>(1)
    yield* Stream.merge(Stream.merge(SubscriptionRef.changes(tracks.version), inbox.changes), rekordbox.changes).pipe(
      Stream.runForEach(() => Queue.offer(wake, undefined)),
      Effect.forkScoped,
    )
    yield* Queue.take(wake).pipe(
      Effect.andThen(sweep),
      Effect.tapCause((cause) => Effect.logWarning("Duplicates", cause)),
      Effect.catchCause(() => Effect.void),
      Effect.andThen(Effect.sleep(PAUSE_MILLIS)),
      Effect.forever,
      Effect.forkScoped,
    )

    return {
      keepers: SubscriptionRef.changes(keepers),
      versions: SubscriptionRef.changes(versions),
      library: SubscriptionRef.changes(library),
      coldStorage: SubscriptionRef.changes(cold),
      libraryLeft: SubscriptionRef.changes(libraryLeft),
    }
  })

export type Duplicates = Effect.Success<ReturnType<typeof openDuplicates>>
