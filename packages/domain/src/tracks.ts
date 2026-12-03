import { Clock, Effect, Semaphore, SubscriptionRef } from "effect"
import type { TrackTags } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { inspectCover } from "./cover.ts"
import { spotifyIdIn } from "./enrichment-rules.ts"
import { MuseFs, type FileInfo } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import type { CoverState } from "./required-fields.ts"
import { type CachedRead, openTrackCache } from "./track-cache.ts"
import type { AudioTags } from "./types.ts"
import { fromVaultPath, toVaultPath, type Vault, withoutRoot } from "./vault.ts"

/** A file is picked up once its size and modified time hold still for this long. */
export const SETTLE_MILLIS = 2_000

/** Decoding is heavy; more at once only makes each slower. */
const READS_AT_ONCE = 2

export type FileStamp = Pick<FileInfo, "size" | "mtimeMs">

export const sameFile = (a: FileStamp, b: FileStamp): boolean => a.size === b.size && a.mtimeMs === b.mtimeMs

export const NO_TAGS: TrackTags = {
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

export const trackTags = (tags: AudioTags): TrackTags => ({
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

/** What is known of every audio file in every room. */
export const openTracks = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const cache = yield* openTrackCache(vault.cachePath)
    const reads = new Map<string, CachedRead>((yield* cache.all).map((read) => [read.path, read]))
    const since = yield* cache.since
    /** Forgotten with the path, so a file that comes back there is new again. */
    const noteSince = Effect.fnUntraced(function* (path: string) {
      if (since.has(path)) return
      const now = yield* Clock.currentTimeMillis
      since.set(path, now)
      yield* cache.keepSince(path, now)
    })
    const version = yield* SubscriptionRef.make(0)
    // Apart, so an arrival never waits for a Library that is being read for the first time.
    const limits = { arrival: yield* Semaphore.make(READS_AT_ONCE), stored: yield* Semaphore.make(READS_AT_ONCE) }

    const changed = SubscriptionRef.update(version, (n) => n + 1)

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

    /** Decodes a file without remembering anything about it but its fingerprint. */
    const decode = Effect.fnUntraced(function* (
      path: string,
      info: FileStamp,
      limit: keyof typeof limits = "arrival",
    ): Effect.fn.Return<CachedRead> {
      const probe = yield* limits[limit]
        .withPermits(1)(identity.probe(path))
        .pipe(Effect.catch((error) => Effect.succeed({ failed: error.cause } as const)))
      const base = { path: toVaultPath(vault, path), size: info.size, mtimeMs: info.mtimeMs }
      if ("failed" in probe) {
        return {
          ...base,
          identity: "",
          pcm: "",
          playable: false,
          unplayableReason: withoutRoot(vault, probe.failed),
          format: formatFromPath(path),
          tags: NO_TAGS,
          cover: "none",
          durationSecs: 0,
          spotifyId: null,
        }
      }
      if (probe.identityHint) yield* cache.keepFingerprint(probe.identityHint, probe.fingerprint)
      return {
        ...base,
        identity: probe.identityHint,
        pcm: probe.pcmSha256 ?? "",
        playable: probe.playable,
        unplayableReason: probe.unplayableReason ? withoutRoot(vault, probe.unplayableReason) : null,
        format: probe.format,
        tags: trackTags(probe.tags),
        cover: yield* coverOf(path, probe.tags),
        durationSecs: probe.durationSecs,
        spotifyId: spotifyIdIn(probe.tags.links ?? []),
      }
    })

    const stampOf = (path: string) => fs.stat(fromVaultPath(vault, path)).pipe(Effect.catch(() => Effect.succeed(null)))

    return {
      /** By vault path. A file being read for the first time isn't here yet. */
      reads: reads as ReadonlyMap<string, CachedRead>,
      /** A path, and when this machine first saw a file there. */
      placeOf: ({ path }: CachedRead) => ({ path, since: since.get(path) ?? Infinity }),
      /** Goes up whenever `reads`, or what is waiting to be read, may have changed. */
      version,
      changed,
      settle,
      decode,
      stampOf,
      /** Whether a file is still exactly what was read. */
      isCurrent: (read: CachedRead) => Effect.map(stampOf(read.path), (info) => info !== null && sameFile(info, read)),
      /** What is known of a file, decoding it if need be. */
      readAt: (path: string, info: FileStamp) =>
        Effect.suspend(() => {
          const known = reads.get(path)
          return known && sameFile(info, known) ? Effect.succeed(known) : decode(fromVaultPath(vault, path), info)
        }),
      remember: (read: CachedRead) =>
        Effect.suspend(() => {
          reads.set(read.path, read)
          return noteSince(read.path).pipe(Effect.andThen(cache.put(read)), Effect.andThen(changed))
        }),
      forget: Effect.fnUntraced(function* (paths: readonly string[]) {
        const known = paths.filter((path) => reads.delete(path))
        for (const path of known) {
          since.delete(path)
          yield* cache.remove(path)
        }
        if (known.length > 0) yield* changed
      }),
      fingerprint: cache.fingerprint,
      cover: cache.cover,
      hasCover: cache.hasCover,
      keepCover: cache.keepCover,
    }
  })

export type Tracks = Effect.Success<ReturnType<typeof openTracks>>
