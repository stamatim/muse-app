import { Effect, FiberMap, Schedule, Semaphore, Stream, SubscriptionRef } from "effect"
import { basename, dirname, extname, join, relative, sep } from "node:path"
import type { InboxTrack, Source, TrackTags } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { inspectCover } from "./cover.ts"
import { libraryFilename } from "./filename.ts"
import { MuseFs, type FileInfo } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import { isArrival, isIgnoredPath, sourceFromFolder } from "./inbox-files.ts"
import { readSources, rememberSource } from "./muse-system.ts"
import { VaultWatcher } from "./ports.ts"
import { type CoverState, missingFields } from "./required-fields.ts"
import { type CachedRead, openTrackCache } from "./track-cache.ts"
import type { AudioTags } from "./types.ts"
import type { Role } from "./role.ts"
import { fromVaultPath, toVaultPath, type Vault, withoutRoot } from "./vault.ts"

/** A file is picked up once its size and modified time hold still for this long. */
export const SETTLE_MILLIS = 2_000

/** Decoding is heavy; more at once only makes each slower. */
const READS_AT_ONCE = 2

type FileStamp = Pick<FileInfo, "size" | "mtimeMs">

const sameFile = (a: FileStamp, b: FileStamp): boolean => a.size === b.size && a.mtimeMs === b.mtimeMs

const NO_TAGS: TrackTags = {
  title: null,
  artist: null,
  albumArtist: null,
  album: null,
  date: null,
  genres: null,
  remixer: null,
  label: null,
  isrc: null,
  catalogNumber: null,
}

const trackTags = (tags: AudioTags): TrackTags => ({
  title: tags.title ?? null,
  artist: tags.artist ?? null,
  albumArtist: tags.albumArtist ?? null,
  album: tags.album ?? null,
  date: tags.date ?? null,
  genres: tags.genres ?? null,
  remixer: tags.remixer ?? null,
  label: tags.label ?? null,
  isrc: tags.isrc ?? null,
  catalogNumber: tags.catalogNumber ?? null,
})

/** Watches one vault's Inbox for as long as its scope is open. A reader writes nothing but its own cache. */
export const openInbox = (vault: Vault, role: Role) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const watcher = yield* VaultWatcher
    const cache = yield* openTrackCache(vault.cachePath)
    const reads = new Map<string, CachedRead>((yield* cache.all).map((read) => [read.path, read]))
    const tracks = yield* SubscriptionRef.make<ReadonlyMap<string, InboxTrack>>(new Map())
    const work = yield* FiberMap.make<string>()
    const readLimit = yield* Semaphore.make(READS_AT_ONCE)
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
        for (const path of gone) {
          reads.delete(path)
          yield* cache.remove(path)
        }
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
      tags: NO_TAGS,
      coverSide: null,
      revision: "",
      lane: null,
      missing: [],
      targetName: null,
      format: formatFromPath(path),
      durationSecs: null,
    })

    const readTrack = (read: CachedRead, source: Source): InboxTrack => {
      const path = fromVaultPath(vault, read.path)
      const missing = read.playable ? missingFields(source, read.tags, read.cover) : []
      return {
        ...draft(path, source),
        state: read.playable ? "read" : "unplayable",
        unplayableReason: read.unplayableReason,
        tags: read.tags,
        coverSide: typeof read.cover === "string" ? null : read.cover.side,
        revision: `${read.size}-${read.mtimeMs}`,
        lane: read.playable && missing.length === 0 ? "ready" : "attention",
        missing,
        targetName: read.playable ? libraryFilename(read.tags, extname(path)) : null,
        format: read.format,
        durationSecs: read.playable ? read.durationSecs : null,
      }
    }

    /** Waits for the file to hold still. Null when it is empty or goes away. */
    const settle = Effect.fnUntraced(function* (path: string) {
      const look = fs.stat(path).pipe(Effect.catch(() => Effect.succeed(null)))
      let before = yield* look
      while (before) {
        yield* Effect.sleep(SETTLE_MILLIS)
        const now = yield* look
        if (now && sameFile(before, now)) return now.size > 0 ? now : null
        before = now
      }
      return null
    })

    const coverOf = (path: string, tags: AudioTags) =>
      Effect.gen(function* () {
        if (!tags.hasCover) return "none" as const
        const cover = yield* identity.readCover(path).pipe(Effect.mapError(() => "unreadable" as const))
        if (!cover) return "none" as const
        const { width, height } = yield* inspectCover(cover.bytes)
        return { side: Math.min(width, height) }
      }).pipe(Effect.catch((problem): Effect.Effect<CoverState> => Effect.succeed(problem)))

    /** Decodes a file without remembering anything about it. */
    const decode = Effect.fnUntraced(function* (path: string, info: FileStamp) {
      const probe = yield* readLimit
        .withPermits(1)(identity.probe(path))
        .pipe(Effect.catch((error) => Effect.succeed({ failed: error.cause } as const)))
      const base = { path: toVaultPath(vault, path), size: info.size, mtimeMs: info.mtimeMs }
      const result: CachedRead =
        "failed" in probe
          ? {
              ...base,
              identity: "",
              playable: false,
              unplayableReason: withoutRoot(vault, probe.failed),
              format: formatFromPath(path),
              tags: NO_TAGS,
              cover: "none",
              durationSecs: 0,
            }
          : {
              ...base,
              identity: probe.identityHint,
              playable: probe.playable,
              unplayableReason: probe.unplayableReason ? withoutRoot(vault, probe.unplayableReason) : null,
              format: probe.format,
              tags: trackTags(probe.tags),
              cover: yield* coverOf(path, probe.tags),
              durationSecs: probe.durationSecs,
            }
      return result
    })

    const remember = (read: CachedRead) => {
      reads.set(read.path, read)
      return cache.put(read)
    }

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

    const arrive = Effect.fnUntraced(function* (path: string, found: FileInfo) {
      const vaultPath = toVaultPath(vault, path)
      const folder = sourceFromFolder(partsOf(path))
      const known = reads.get(vaultPath)
      let result: CachedRead
      if (known && sameFile(found, known)) {
        result = known
      } else {
        const info = yield* settle(path)
        if (!info) return
        // Muse itself may have changed the file, and read it, in the meantime.
        const since = reads.get(vaultPath)
        if (since && sameFile(info, since)) {
          result = since
        } else {
          yield* show(draft(path, folder ?? "Other"))
          result = yield* decode(path, info)
          yield* remember(result)
        }
      }
      yield* show(readTrack(result, yield* settleSource(result, folder)))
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
      if (isIgnoredPath(parts)) return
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

    const stampOf = (path: string) => fs.stat(fromVaultPath(vault, path)).pipe(Effect.catch(() => Effect.succeed(null)))

    /** Shows a file Muse has just written, without waiting for it to settle. */
    const accept = Effect.fnUntraced(function* (read: CachedRead) {
      const info = yield* stampOf(read.path)
      const fresh = info ? { ...read, size: info.size, mtimeMs: info.mtimeMs } : read
      yield* remember(fresh)
      yield* look(fromVaultPath(vault, read.path))
    })

    return {
      find: (path: string) =>
        Effect.map(SubscriptionRef.get(tracks), (current) => {
          const track = current.get(path)
          const read = reads.get(path)
          return track && read ? { track, read } : null
        }),
      /** Whether a file is still exactly what was read. */
      isCurrent: (read: CachedRead) => Effect.map(stampOf(read.path), (info) => info !== null && sameFile(info, read)),
      look: (path: string) => look(fromVaultPath(vault, path)),
      decode,
      /** What is known of a file in any room, decoding it if need be. */
      readAt: (path: string, info: FileStamp) =>
        Effect.suspend(() => {
          const known = reads.get(path)
          return known && sameFile(info, known) ? Effect.succeed(known) : decode(fromVaultPath(vault, path), info)
        }),
      accept,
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
