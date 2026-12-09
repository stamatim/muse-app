import { Effect, FiberMap, Schedule, Semaphore, Stream, SubscriptionRef } from "effect"
import { basename, dirname, extname, join, relative, sep } from "node:path"
import { createHash } from "node:crypto"
import type { Genres, InboxTrack, Source } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { NO_RECORD, toMatch, toSpotifyMatch } from "./catalog-record.ts"
import { COVER_MIN } from "./cover.ts"
import { libraryFilename } from "./filename.ts"
import { MuseFs, type FileInfo } from "./fs.ts"
import { withOwnGenres } from "./genres.ts"
import { isArrival, isConflictCopy, isIgnoredPath, sourceFromFolder } from "./inbox-files.ts"
import { type Enriching, isEnriched, isOnSpotify } from "./enrichment-rules.ts"
import { isSpotifyUnasked, isUnasked, queryFor, spotifyQueryFor } from "./matching.ts"
import { readSaid, readSources, rememberSource, type WorkSaid } from "./muse-system.ts"
import { mergeTags, type Said } from "./origins.ts"
import { VaultWatcher } from "./ports.ts"
import { missingFields, REQUIRED_TAGS } from "./required-fields.ts"
import type { Role } from "./role.ts"
import type { CachedRead } from "./track-cache.ts"
import { sameFile, type Tracks } from "./tracks.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

const NOTHING_SAID: WorkSaid = { edits: {}, beatport: null, spotify: null, ownCovers: [] }

/** A WIP's WAV goes into the Library as an AIFF, whose tags rekordbox reads (#70). */
export const isConverted = (source: Source, format: string): boolean => source === "WIP" && format === "wav"

/** Everything that decides how a track looks, and what it is based on. */
export type Seen = {
  readonly track: InboxTrack
  readonly said: Said
  readonly work: WorkSaid
  /** Beatport's cover, when that is the one that counts. */
  readonly coverUrl: string | null
}

/** Watches one vault's Inbox for as long as its scope is open. A reader writes nothing but its own cache. */
export const openInbox = (
  vault: Vault,
  role: Role,
  files: Tracks,
  /** Which catalogs tracks are being enriched from, so that one that hasn't been asked yet has to wait. */
  isEnriching: Effect.Effect<Enriching>,
  /** The user's genres, the only ones a track can have. */
  genres: Effect.Effect<Genres>,
  /** Told of every path the Inbox ignores, as a Sync conflict copy is one (#69). */
  ignored: (path: string) => Effect.Effect<void> = () => Effect.void,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const watcher = yield* VaultWatcher
    const { reads } = files
    const tracks = yield* SubscriptionRef.make<ReadonlyMap<string, InboxTrack>>(new Map())
    const work = yield* FiberMap.make<string>()
    const recordLimit = yield* Semaphore.make(1)

    const partsOf = (path: string): string[] => relative(vault.inbox, path).split(sep)

    const show = (track: InboxTrack) =>
      SubscriptionRef.update(tracks, (current) => new Map(current).set(track.path, track))

    const forget = (vaultPath: string) =>
      Effect.gen(function* () {
        const gone = [...new Set([...reads.keys(), ...(yield* SubscriptionRef.get(tracks)).keys()])].filter(
          (path) => path === vaultPath || path.startsWith(`${vaultPath}/`),
        )
        if (gone.length === 0) return
        yield* files.forget(gone)
        yield* SubscriptionRef.update(tracks, (current) => {
          const next = new Map(current)
          for (const path of gone) next.delete(path)
          return next
        })
      })

    const draft = (path: string, source: Source): InboxTrack => ({
      path: toVaultPath(vault, path),
      fileName: basename(path),
      source,
      state: "reading",
      unplayableReason: null,
      ...mergeTags({}),
      coverSide: null,
      coverOrigin: null,
      match: null,
      spotify: null,
      revision: "",
      lane: null,
      missing: [],
      targetName: null,
      format: formatFromPath(path),
      durationSecs: null,
      keeper: null,
      swap: null,
      version: null,
      unmappedGenre: null,
      conflict: null,
    })

    const see = (read: CachedRead, source: Source, work: WorkSaid, enriching: Enriching, book: Genres): Seen => {
      const path = fromVaultPath(vault, read.path)
      const record = isEnriched(source) ? work.beatport : null
      const spotifyRecord = isOnSpotify(source) ? work.spotify : null
      const { said, unmapped } = withOwnGenres(
        {
          You: work.edits,
          Beatport: record?.match?.tags ?? {},
          Spotify: spotifyRecord?.match?.tags ?? {},
          File: read.tags,
        },
        book,
        source,
      )
      const { tags, origins, others } = mergeTags(said)
      const isOwnCover = work.ownCovers.includes(formatFromPath(path))
      const found = record?.match && record.cover?.url === record.match.cover ? record.cover : null
      const coverUrl = found && (found.side ?? 0) >= COVER_MIN && !isOwnCover ? found.url : null
      const cover = coverUrl ? { side: found!.side! } : read.cover
      const missing = read.playable ? missingFields(source, tags, cover) : []
      const isDecoded = read.playable && read.identity !== ""
      // Spotify goes first, as what it says is part of what Beatport is asked.
      const isSpotifyWaiting =
        enriching.spotify &&
        isDecoded &&
        isOnSpotify(source) &&
        isSpotifyUnasked(spotifyQueryOf(read, work), spotifyRecord ?? NO_RECORD)
      const isWaiting =
        enriching.beatport &&
        isDecoded &&
        isEnriched(source) &&
        (isSpotifyWaiting || isUnasked(queryOf(read, source, work), record ?? NO_RECORD))
      const isCoverDue = enriching.beatport && !isOwnCover && Boolean(record?.match?.cover) && found === null
      const match = read.playable ? toMatch(record, isWaiting) : null
      const spotify = read.playable ? toSpotifyMatch(spotifyRecord, isSpotifyWaiting) : null
      // Filling in a No match card by hand settles it.
      const isByHand = missing.length === 0 && REQUIRED_TAGS.some((field) => work.edits[field])
      // Spotify's exact match is enough without Beatport's, if it leaves nothing Required missing (#64).
      const isAsking = match?.state === "pick" || (match?.state === "none" && !isByHand && spotify?.state !== "matched")
      const stamp = `${read.size}-${read.mtimeMs}`
      const track: InboxTrack = {
        ...draft(path, source),
        state: read.playable ? "read" : "unplayable",
        unplayableReason: read.unplayableReason,
        tags,
        origins,
        others,
        coverSide: typeof cover === "string" ? null : cover.side,
        coverOrigin: cover === "none" ? null : coverUrl ? "Beatport" : isOwnCover ? "You" : "File",
        match,
        spotify,
        revision: coverUrl ? `${stamp}-${createHash("sha256").update(coverUrl).digest("hex").slice(0, 8)}` : stamp,
        lane:
          // A match is Ready only with its cover, or the file's own would go to the Library instead.
          match?.state !== "pick" && (isWaiting || isCoverDue || isSpotifyWaiting)
            ? null
            : read.playable && missing.length === 0 && !isAsking
              ? "ready"
              : "attention",
        missing,
        targetName: read.playable
          ? libraryFilename(tags, isConverted(source, read.format) ? ".aiff" : extname(path))
          : null,
        format: read.format,
        durationSecs: read.playable ? read.durationSecs : null,
        unmappedGenre: read.playable ? unmapped : null,
      }
      return { track, said, work, coverUrl }
    }

    /** What Beatport is asked. Spotify's answer is part of it: an ISRC, or a cleaner title. */
    const queryOf = (read: CachedRead, source: Source, { edits, spotify }: WorkSaid) => {
      const fromSpotify = isOnSpotify(source) ? (spotify?.match?.tags ?? {}) : {}
      const { tags } = mergeTags({ You: edits, Spotify: fromSpotify, File: read.tags })
      return queryFor(source, read.path, tags, read.durationSecs)
    }

    const spotifyQueryOf = (read: CachedRead, { edits }: WorkSaid) =>
      spotifyQueryFor(read.spotifyId, mergeTags({ You: edits, File: read.tags }).tags, read.durationSecs)

    /** Reads what the Work's file says now. `enriching` overrides whether its catalogs are being asked. */
    const seeNow = Effect.fnUntraced(function* (read: CachedRead, source: Source, enriching?: Enriching) {
      const work = read.identity
        ? yield* readSaid(vault.settings, read.identity).pipe(Effect.provideService(MuseFs, fs))
        : NOTHING_SAID
      return see(read, source, work, enriching ?? (yield* isEnriching), yield* genres)
    })

    /** Whether another file of this Work and format is still on disk, and so already owns the recorded Source. */
    const hasTwin = Effect.fnUntraced(function* (mine: CachedRead) {
      for (const other of reads.values()) {
        if (other.path === mine.path || other.identity !== mine.identity || other.format !== mine.format) continue
        if (yield* fs.exists(fromVaultPath(vault, other.path))) return true
      }
      return false
    })

    const settleSource = (result: CachedRead, folder: Source | null) =>
      recordLimit.withPermits(1)(
        Effect.gen(function* () {
          if (!result.identity) return folder ?? "Other"
          const recorded = (yield* readSources(vault.settings, result.identity))[result.format] ?? null
          const source = folder ?? recorded ?? "Other"
          if (role === "writer" && source !== recorded && !(recorded && (yield* hasTwin(result)))) {
            yield* rememberSource(vault.settings, result.identity, result.format, source)
          }
          return source
        }).pipe(
          // A work file that can't be read or written must not hide the track.
          Effect.tapError((error) => Effect.logWarning(`Source of ${result.path}`, error)),
          Effect.catch(() => Effect.succeed(folder ?? ("Other" as const))),
          Effect.provideService(MuseFs, fs),
        ),
      )

    const showRead = Effect.fnUntraced(function* (read: CachedRead, folder: Source | null) {
      const source = yield* settleSource(read, folder)
      const { track } = yield* seeNow(read, source).pipe(
        Effect.tapError((error) => Effect.logWarning(`What is known of ${read.path}`, error)),
        Effect.catch(() =>
          Effect.map(Effect.all([isEnriching, genres]), ([isOn, book]) => see(read, source, NOTHING_SAID, isOn, book)),
        ),
      )
      yield* show(track)
    })

    const arrive = Effect.fnUntraced(function* (path: string, found: FileInfo) {
      const vaultPath = toVaultPath(vault, path)
      const folder = sourceFromFolder(partsOf(path))
      const known = reads.get(vaultPath)
      let result: CachedRead
      if (known && sameFile(found, known)) {
        result = known
      } else {
        const info = yield* files.settle(path)
        if (!info) return
        // Muse itself may have changed the file, and read it, in the meantime.
        const since = reads.get(vaultPath)
        if (since && sameFile(info, since)) {
          result = since
        } else {
          yield* show(draft(path, folder ?? "Other"))
          result = yield* files.decode(path, info)
          yield* files.remember(result)
        }
      }
      yield* showRead(result, folder)
    })

    /** On a case-insensitive disk a track's old path still resolves after `Track.wav` becomes `track.wav`. */
    const isOldSpelling = Effect.fnUntraced(function* (path: string) {
      if (!(yield* SubscriptionRef.get(tracks)).has(toVaultPath(vault, path))) return false
      const spellings = yield* fs.readDir(dirname(path)).pipe(Effect.catch(() => Effect.succeed<string[]>([])))
      return !spellings.includes(basename(path))
    })

    /** Looks at what is really at a path, and starts whatever work that calls for. */
    const look: (path: string) => Effect.Effect<void> = Effect.fnUntraced(function* (path: string) {
      const parts = path === vault.inbox ? [] : partsOf(path)
      // Also rules out `..`, so nothing outside the Inbox gets in.
      if (isIgnoredPath(parts)) return yield* ignored(path)
      const info = yield* fs.stat(path).pipe(Effect.catch(() => Effect.succeed(null)))
      if (!info) {
        yield* FiberMap.remove(work, path)
        yield* forget(toVaultPath(vault, path))
      } else if (info.isDirectory) {
        const entries = yield* fs.readDir(path).pipe(Effect.catch(() => Effect.succeed<string[]>([])))
        yield* Effect.forEach(entries, (name) => look(join(path, name)), { discard: true })
      } else if (yield* isOldSpelling(path)) {
        yield* FiberMap.remove(work, path)
        yield* forget(toVaultPath(vault, path))
      } else if (isArrival(parts)) {
        yield* FiberMap.run(work, path, arrive(path, info))
      }
    })

    /** Drops what is no longer on disk, then looks at everything that is. */
    const scan = Effect.gen(function* () {
      for (const path of new Set([...reads.keys(), ...(yield* SubscriptionRef.get(tracks)).keys()])) {
        // The other rooms are not the Inbox's to check.
        if (!path.startsWith(`${basename(vault.inbox)}/`)) continue
        if (!(yield* fs.exists(fromVaultPath(vault, path)))) yield* forget(path)
      }
      yield* look(vault.inbox)
    })

    // Watching begins before the scan, so nothing that lands in between is missed. A watcher
    // that breaks is replaced, and the scan catches whatever it did not report.
    yield* Effect.gen(function* () {
      const changes = yield* watcher.watch(vault.inbox)
      yield* scan
      yield* Stream.runForEach(changes, look)
    }).pipe(
      Effect.scoped,
      Effect.tapCause((cause) => Effect.logWarning("Inbox watcher", cause)),
      Effect.retry(Schedule.spaced("5 seconds")),
      Effect.forkScoped,
    )

    /** Shows a file Muse has just written, without waiting for it to settle, before whatever comes next. */
    const accept = Effect.fnUntraced(function* (read: CachedRead) {
      const path = fromVaultPath(vault, read.path)
      // An undo can put a Sync conflict copy back. It is never a track of any room.
      if (isConflictCopy(basename(path))) return yield* files.forget([read.path])
      const info = yield* files.stampOf(read.path)
      const fresh = info ? { ...read, size: info.size, mtimeMs: info.mtimeMs } : read
      yield* files.remember(fresh)
      if (info && isArrival(partsOf(path))) {
        yield* FiberMap.remove(work, path)
        yield* showRead(fresh, sourceFromFolder(partsOf(path)))
      }
      yield* look(path)
    })

    /** Shows the Work's other files with its edits as they are now. */
    const refreshWork = Effect.fnUntraced(function* (mine: CachedRead) {
      const shown = yield* SubscriptionRef.get(tracks)
      for (const { path, identity } of reads.values()) {
        if (path !== mine.path && identity === mine.identity && shown.has(path)) {
          yield* look(fromVaultPath(vault, path))
        }
      }
    })

    return {
      find: (path: string) =>
        Effect.map(SubscriptionRef.get(tracks), (current) => {
          const track = current.get(path)
          const read = reads.get(path)
          return track && read ? { track, read } : null
        }),
      /** Every track that has been read, with the read it is based on. */
      list: Effect.map(SubscriptionRef.get(tracks), (current) =>
        [...current.values()].flatMap((track) => {
          const read = reads.get(track.path)
          return track.state === "read" && read ? [{ track, read }] : []
        }),
      ),
      look: (path: string) => look(fromVaultPath(vault, path)),
      /** A track as it would look now. Fails when the Work's file can't be read. */
      seeNow,
      queryOf,
      spotifyQueryOf,
      /** Shows every track again, as whether tracks are enriched has changed. */
      refresh: Effect.flatMap(SubscriptionRef.get(tracks), (current) =>
        Effect.forEach(current.keys(), (path) => look(fromVaultPath(vault, path)), { discard: true }),
      ),
      accept,
      refreshWork,
      /** Muse moved a file. Into the Inbox it appears at once; out of it, it is gone. */
      moved: (from: string, read: CachedRead) =>
        Effect.gen(function* () {
          yield* FiberMap.remove(work, fromVaultPath(vault, from))
          yield* forget(from)
          yield* accept(read)
        }),
      changes: Stream.map(SubscriptionRef.changes(tracks), (current): readonly InboxTrack[] =>
        [...current.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      ),
    }
  })

export type Inbox = Effect.Success<ReturnType<typeof openInbox>>
