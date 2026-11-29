import { Effect, FiberMap, Schedule, Semaphore, Stream, SubscriptionRef } from "effect"
import { basename, dirname, join, relative, sep } from "node:path"
import type { InboxTrack, Source } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { MuseFs, type FileInfo } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import { isArrival, isIgnoredPath, sourceFromFolder } from "./inbox-files.ts"
import { readSources, rememberSource } from "./muse-system.ts"
import { VaultWatcher } from "./ports.ts"
import { type CachedRead, openTrackCache } from "./track-cache.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

/** A file is picked up once its size and modified time hold still for this long. */
export const SETTLE_MILLIS = 2_000

/** Decoding is heavy; more at once only makes each slower. */
const READS_AT_ONCE = 2

type FileStamp = Pick<FileInfo, "size" | "mtimeMs">

const sameFile = (a: FileStamp, b: FileStamp): boolean => a.size === b.size && a.mtimeMs === b.mtimeMs

/** Watches one vault's Inbox for as long as its scope is open. */
export const openInbox = (vault: Vault) =>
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
      title: null,
      artist: null,
      format: formatFromPath(path),
      durationSecs: null,
    })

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

    const read = Effect.fnUntraced(function* (path: string, info: FileInfo) {
      const vaultPath = toVaultPath(vault, path)
      const probe = yield* readLimit
        .withPermits(1)(identity.probe(path))
        .pipe(Effect.catch((error) => Effect.succeed({ failed: error.cause } as const)))
      const base = { path: vaultPath, size: info.size, mtimeMs: info.mtimeMs }
      const result: CachedRead =
        "failed" in probe
          ? {
              ...base,
              identity: "",
              playable: false,
              unplayableReason: probe.failed,
              format: formatFromPath(path),
              title: null,
              artist: null,
              durationSecs: 0,
            }
          : {
              ...base,
              identity: probe.identityHint,
              playable: probe.playable,
              unplayableReason: probe.unplayableReason ?? null,
              format: probe.format,
              title: probe.tags.title ?? null,
              artist: probe.tags.artist ?? null,
              durationSecs: probe.durationSecs,
            }
      reads.set(vaultPath, result)
      yield* cache.put(result)
      return result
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
          if (source !== recorded && !(recorded && (yield* hasTwin(result)))) {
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
        yield* show(draft(path, folder ?? "Other"))
        result = yield* read(path, info)
      }
      const source = yield* settleSource(result, folder)
      yield* show({
        ...draft(path, source),
        state: result.playable ? "read" : "unplayable",
        unplayableReason: result.unplayableReason,
        title: result.title,
        artist: result.artist,
        format: result.format,
        durationSecs: result.playable ? result.durationSecs : null,
      })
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

    return {
      changes: Stream.map(SubscriptionRef.changes(tracks), (current): readonly InboxTrack[] =>
        [...current.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      ),
    }
  })
