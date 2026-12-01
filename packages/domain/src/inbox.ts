import { Effect, FiberMap, Schedule, Semaphore, Stream, SubscriptionRef } from "effect"
import { basename, dirname, extname, join, relative, sep } from "node:path"
import type { InboxTrack, Source, TagEdits } from "@muse/contract"

import { formatFromPath } from "./audio.ts"
import { libraryFilename } from "./filename.ts"
import { MuseFs, type FileInfo } from "./fs.ts"
import { isArrival, isIgnoredPath, sourceFromFolder } from "./inbox-files.ts"
import { readEdits, readSources, rememberSource } from "./muse-system.ts"
import { mergeTags } from "./origins.ts"
import { VaultWatcher } from "./ports.ts"
import { missingFields } from "./required-fields.ts"
import type { Role } from "./role.ts"
import type { CachedRead } from "./track-cache.ts"
import { sameFile, type Tracks } from "./tracks.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

/** Watches one vault's Inbox for as long as its scope is open. A reader writes nothing but its own cache. */
export const openInbox = (vault: Vault, role: Role, files: Tracks) =>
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
      revision: "",
      lane: null,
      missing: [],
      targetName: null,
      format: formatFromPath(path),
      durationSecs: null,
      keeper: null,
      swap: null,
    })

    const readTrack = (read: CachedRead, source: Source, edits: TagEdits): InboxTrack => {
      const path = fromVaultPath(vault, read.path)
      const { tags, origins } = mergeTags({ You: edits, File: read.tags })
      const missing = read.playable ? missingFields(source, tags, read.cover) : []
      return {
        ...draft(path, source),
        state: read.playable ? "read" : "unplayable",
        unplayableReason: read.unplayableReason,
        tags,
        origins,
        coverSide: typeof read.cover === "string" ? null : read.cover.side,
        revision: `${read.size}-${read.mtimeMs}`,
        lane: read.playable && missing.length === 0 ? "ready" : "attention",
        missing,
        targetName: read.playable ? libraryFilename(tags, extname(path)) : null,
        format: read.format,
        durationSecs: read.playable ? read.durationSecs : null,
      }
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

    const editsOf = (read: CachedRead): Effect.Effect<TagEdits> =>
      read.identity
        ? readEdits(vault.settings, read.identity).pipe(
            Effect.tapError((error) => Effect.logWarning(`Edits of ${read.path}`, error)),
            Effect.catch(() => Effect.succeed({})),
            Effect.provideService(MuseFs, fs),
          )
        : Effect.succeed({})

    const showRead = Effect.fnUntraced(function* (read: CachedRead, folder: Source | null) {
      const source = yield* settleSource(read, folder)
      yield* show(readTrack(read, source, yield* editsOf(read)))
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
    const refreshTwins = Effect.fnUntraced(function* (mine: CachedRead) {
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
      accept,
      refreshTwins,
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
