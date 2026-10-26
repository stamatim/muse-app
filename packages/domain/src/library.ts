import { basename, dirname, extname, join } from "node:path"
import { Effect } from "effect"

import { formatFromPath } from "./audio.ts"
import { IndexCache } from "./cache.ts"
import { DjLibraryPathMissing, NotProcessed, TrackNotFound, VaultNotChosen, WindowsUnsupported } from "./errors.ts"
import { checkAbort } from "./job-control.ts"
import {
  decideNearMiss,
  readNearMisses,
  shouldReportNearMiss,
  upsertNearMiss,
  writeNearMisses,
  type NearMissDecision,
} from "./near-miss.ts"
import { formatFilename } from "./filename.ts"
import {
  applyLibraryFieldEdits,
  mergeLibraryFields,
  preserveUserLibraryEdits,
  type LibraryFieldDraft,
  type LibraryFields,
} from "./library-fields.ts"
import { MuseFs } from "./fs.ts"
import { IdentityEngine } from "./identity.ts"
import { classifyComparison, decideIdentity } from "./identity-policy.ts"
import {
  attachDownloadedCover,
  Downloader,
  findDownloadedThumbnail,
  relocateSidecar,
  survivingIngestPath,
} from "./ingest.ts"
import { addSchemaField, ensureMuseSystem, listWorks, readSchema, readWork, removeSchemaField, writeWork } from "./muse-system.ts"
import { destinationDirectory, isInside, resolveSettings, roomForPath } from "./rooms.ts"
import { assertSupportedPlatform } from "./settings.ts"
import type {
  AppSettings,
  AudioTags,
  IdentityReport,
  IndexSyncReport,
  MetadataInput,
  ProbeResult,
  ProbeSnapshot,
  ResolvedSettings,
  Room,
  SchemaField,
  TrackRecord,
  WorkRecord,
} from "./types.ts"

const asProbe = (track: TrackRecord): ProbeSnapshot => ({
  path: track.path,
  playable: track.playable,
  unplayableReason: track.unplayableReason,
  pcmSha256: track.pcmSha256,
  fingerprint: track.fingerprint,
  identityHint: track.identity,
  format: track.format,
  codec: track.codec,
  sampleRate: track.sampleRate,
  channels: track.channels,
  bitsPerSample: track.bitsPerSample,
  durationSecs: track.durationSecs,
  tags: {
    title: track.title,
    artist: track.artist,
    albumArtist: track.albumArtist,
    album: track.album,
    date: track.date,
    trackNumber: track.trackNumber,
    genres: track.genres,
    remixer: track.remixer,
    label: track.label,
    bpm: track.bpm != null ? String(track.bpm) : null,
    key: track.musicalKey,
    hasCover: track.hasCover,
  },
})

const tagsFromProbe = (probe: ProbeResult): AudioTags => probe.tags

const toTrack = (args: {
  path: string
  identity: string
  probe: ProbeResult
  room: Room
  processed: boolean
  keeper: boolean
  work: WorkRecord
  mtimeMs: number
  size: number
  existing?: LibraryFields
}): TrackRecord => ({
  identity: args.identity,
  path: args.path,
  format: args.probe.format || formatFromPath(args.path),
  room: args.room,
  processed: args.processed,
  keeper: args.keeper,
  playable: args.probe.playable,
  unplayableReason: args.probe.unplayableReason,
  title: args.probe.tags.title,
  artist: args.probe.tags.artist,
  albumArtist: args.probe.tags.albumArtist,
  album: args.probe.tags.album,
  date: args.probe.tags.date,
  trackNumber: args.probe.tags.trackNumber,
  genres: args.probe.tags.genres,
  remixer: args.probe.tags.remixer,
  label: args.probe.tags.label,
  hasCover: args.probe.tags.hasCover,
  ...mergeLibraryFields(args.existing, args.probe.tags),
  receipt: args.work.acquired?.receipt ?? null,
  source: args.work.acquired?.kind ?? null,
  durationSecs: args.probe.durationSecs,
  sampleRate: args.probe.sampleRate,
  channels: args.probe.channels,
  bitsPerSample: args.probe.bitsPerSample,
  codec: args.probe.codec,
  fingerprint: args.probe.fingerprint,
  pcmSha256: args.probe.pcmSha256,
  fields: args.work.fields,
  mtimeMs: args.mtimeMs,
  size: args.size,
})

const scanRoots = (settings: ResolvedSettings): string[] => {
  const roots = [settings.inboxPath, settings.collectionPath, settings.coldStoragePath]
  if (settings.djLibraryPath) roots.push(settings.djLibraryPath)
  return roots
}

export const openResolved = (settings: AppSettings) =>
  Effect.gen(function* () {
    if (process.platform === "win32") {
      return yield* Effect.fail(new WindowsUnsupported())
    }
    if (!settings.vaultPath) {
      return yield* Effect.fail(new VaultNotChosen())
    }
    assertSupportedPlatform()
    const resolved = resolveSettings({ ...settings, vaultPath: settings.vaultPath })
    const fs = yield* MuseFs
    yield* fs.mkdirp(resolved.vaultPath)
    yield* fs.mkdirp(resolved.inboxPath)
    yield* fs.mkdirp(resolved.collectionPath)
    yield* fs.mkdirp(resolved.coldStoragePath)
    yield* fs.mkdirp(resolved.duplicatesPath)
    yield* ensureMuseSystem(resolved)
    const cache = IndexCache.open(resolved.cachePath)
    return { settings: resolved, cache }
  })

const matchWork = (
  incoming: ProbeResult,
  known: readonly { identity: string; probe: ProbeResult }[],
  sameWork: (a: ProbeResult, b: ProbeResult) => Effect.Effect<boolean>,
) =>
  Effect.gen(function* () {
    for (const item of known) {
      if (yield* sameWork(incoming, item.probe)) return item.identity
    }
    return incoming.identityHint || incoming.pcmSha256 || null
  })

const signaturesMatch = (track: TrackRecord, info: { mtimeMs: number; size: number }): boolean =>
  track.size === info.size && Math.abs(track.mtimeMs - info.mtimeMs) < 0.5

const worksAsKnown = (works: readonly WorkRecord[]): { identity: string; probe: ProbeResult }[] =>
  works
    .filter((work) => work.fingerprint.length > 0 || work.pcmSha256)
    .map((work) => ({
      identity: work.identity,
      probe: {
        playable: true,
        fingerprint: work.fingerprint,
        identityHint: work.identity,
        pcmSha256: work.pcmSha256,
        format: "",
        codec: "",
        sampleRate: 0,
        channels: 0,
        bitsPerSample: 0,
        durationSecs: 0,
        tags: { hasCover: false },
      },
    }))

const cacheAsKnown = (tracks: readonly TrackRecord[]): { identity: string; probe: ProbeResult }[] =>
  tracks
    .filter((track) => track.playable && (track.fingerprint.length > 0 || track.pcmSha256))
    .map((track) => ({ identity: track.identity, probe: asProbe(track) }))

const upsertProbed = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  room: Room,
  info: { mtimeMs: number; size: number },
  known: { identity: string; probe: ProbeResult }[],
) =>
  Effect.gen(function* () {
    const identity = yield* IdentityEngine
    const probe = yield* identity.probe(path)
    const matched = yield* matchWork(probe, known, (a, b) => identity.sameWork(a, b))
    const id = matched || probe.identityHint || probe.pcmSha256 || path
    const work = yield* readWork(resolved, id)
    if (!work.fingerprint.length && probe.fingerprint.length) {
      work.fingerprint = probe.fingerprint
      work.pcmSha256 = probe.pcmSha256
      yield* writeWork(resolved, { ...work, identity: id })
    }
    const record = toTrack({
      path,
      identity: id,
      probe,
      room,
      processed: work.processed,
      keeper: room !== "cold",
      work: { ...work, identity: id },
      mtimeMs: info.mtimeMs,
      size: info.size,
      existing: cache.byPath(path),
    })
    cache.upsert(record)
    if (probe.playable) known.push({ identity: id, probe })
    return record
  })

const refreshCachedWork = (resolved: ResolvedSettings, cache: IndexCache, cached: TrackRecord, room: Room) =>
  Effect.gen(function* () {
    const work = yield* readWork(resolved, cached.identity)
    const next: TrackRecord = {
      ...cached,
      room,
      processed: work.processed,
      keeper: room !== "cold",
      fields: work.fields,
      receipt: work.acquired?.receipt ?? cached.receipt,
      source: work.acquired?.kind ?? cached.source,
    }
    cache.upsert(next)
    return next
  })

export type IndexProgress = {
  done: number
  total: number
  path?: string
}

export type SyncIndexOptions = {
  /** Re-decode every file. Used by the explicit Rebuild action. */
  force?: boolean
  /**
   * Re-read `.muse/` YAML for files whose bytes have not changed.
   * Default true so a vault open picks up hand-edits without decoding.
   */
  refreshWorks?: boolean
  /** Limit the walk and removals to these roots (e.g. inbox-only freshness). */
  roots?: readonly string[]
  onProgress?: (progress: IndexProgress) => void
  signal?: AbortSignal
}

export type IndexSyncResult = IndexSyncReport & { tracks: TrackRecord[] }

/**
 * Open-path sync: keep the SQLite cache and only decode files that are new,
 * missing, or whose mtime/size changed (NFR-103).
 */
export const syncIndex = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  options: SyncIndexOptions = {},
) =>
  Effect.gen(function* () {
    const force = options.force === true
    const refreshWorks = options.refreshWorks !== false
    const roots = options.roots ?? scanRoots(resolved)
    const scoped = Boolean(options.roots)
    const fs = yield* MuseFs
    const files = yield* fs.walkAudio(roots)
    const onDisk = new Set(files)
    const inScope = (path: string) => roots.some((root) => isInside(path, root))
    const previous = cache.all()
    let removed = 0
    const removedPaths = new Set<string>()
    for (const track of previous) {
      if (scoped && !inScope(track.path)) continue
      if (!onDisk.has(track.path)) {
        cache.removePath(track.path)
        removedPaths.add(track.path)
        removed += 1
      }
    }

    const remaining = previous.filter((track) => !removedPaths.has(track.path))
    const works = yield* listWorks(resolved)
    const known = force ? worksAsKnown(works) : [...cacheAsKnown(remaining), ...worksAsKnown(works)]

    let added = 0
    let updated = 0
    let unchanged = 0
    let probed = 0

    const total = files.length
    let done = 0
    for (const path of files) {
      yield* checkAbort(options.signal, options.force ? "Rebuild" : "Refresh")
      options.onProgress?.({ done, total, path })
      const room = roomForPath(resolved, path)
      if (!room) {
        done += 1
        continue
      }
      const info = yield* fs.stat(path)
      const cached = cache.byPath(path)
      if (!force && cached && signaturesMatch(cached, info)) {
        if (refreshWorks) yield* refreshCachedWork(resolved, cache, cached, room)
        else if (cached.room !== room) cache.upsert({ ...cached, room, keeper: room !== "cold" })
        unchanged += 1
        done += 1
        options.onProgress?.({ done, total, path })
        continue
      }
      yield* upsertProbed(resolved, cache, path, room, info, known)
      probed += 1
      if (cached) updated += 1
      else added += 1
      done += 1
      options.onProgress?.({ done, total, path })
    }

    return {
      mode: force ? ("rebuild" as const) : ("incremental" as const),
      added,
      updated,
      removed,
      unchanged,
      probed,
      tracks: cache.all(),
    } satisfies IndexSyncResult
  })

/** Full rebuild into a staging cache, then swap atomically so a mid-rebuild failure cannot empty the index. */
export const rebuildIndex = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  onProgress?: (progress: IndexProgress) => void,
  signal?: AbortSignal,
) =>
  Effect.gen(function* () {
    const preserved = new Map(cache.all().map((track) => [track.path, track]))
    const staging = IndexCache.memory()
    const result = yield* syncIndex(resolved, staging, { force: true, refreshWorks: false, onProgress, signal })
    yield* checkAbort(signal, "Rebuild")
    cache.replaceAll(result.tracks.map((track) => preserveUserLibraryEdits(track, preserved.get(track.path))))
    return cache.all()
  })

const moveIntoRoom = (
  resolved: ResolvedSettings,
  path: string,
  room: Room,
  tags: AudioTags,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const directory = destinationDirectory(resolved, room)
    yield* fs.mkdirp(directory)
    const filename =
      formatFilename(resolved.filenamePattern, tags, extname(path).replace(/^\./, "")) ?? basename(path)
    const dest = yield* uniqueDestinationEffect(directory, filename, path)
    if (dest !== path) yield* fs.move(path, dest)
    return dest
  })

/** Same-format losers leave the library but stay on disk (NFR-302 / ADR-0011). */
const moveIntoDuplicates = (resolved: ResolvedSettings, path: string) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    yield* fs.mkdirp(resolved.duplicatesPath)
    const dest = yield* uniqueDestinationEffect(resolved.duplicatesPath, basename(path), path)
    if (dest !== path) yield* fs.move(path, dest)
    return dest
  })

const uniqueDestinationEffect = (directory: string, filename: string, currentPath: string) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const first = join(directory, filename)
    if (first === currentPath) return first
    if (!(yield* fs.exists(first))) return first
    const ext = extname(filename)
    const stem = basename(filename, ext)
    for (let n = 2; n < 1000; n++) {
      const candidate = join(directory, `${stem} (${n})${ext}`)
      if (candidate === currentPath || !(yield* fs.exists(candidate))) return candidate
    }
    return join(directory, `${stem} (${Date.now()})${ext}`)
  })

export type IdentifyPathOptions = {
  treatAsSame?: string
  signal?: AbortSignal
}

export const identifyPath = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  acquired?: WorkRecord["acquired"],
  options?: IdentifyPathOptions,
) =>
  Effect.gen(function* () {
    yield* checkAbort(options?.signal, "Identify")
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    if (!(yield* fs.exists(path))) {
      cache.removePath(path)
      return { kind: "missing" as const, path }
    }
    const probe = yield* identity.probe(path)
    const cachedRow = cache.byPath(path)
    const snapshot: ProbeSnapshot = { ...probe, path }
    const others = cache.all().filter((track) => track.path !== path && track.playable)
    let existing: TrackRecord | undefined
    let nearMiss: { track: TrackRecord; similarity: number } | undefined
    if (options?.treatAsSame) {
      existing = cache.byPath(options.treatAsSame)
    } else {
      for (const track of others) {
        const comparison = yield* identity.compare(probe, asProbe(track))
        const verdict = classifyComparison(comparison)
        if (verdict === "same") {
          existing = track
          break
        }
        if (verdict === "near-miss" && (!nearMiss || comparison.similarity > nearMiss.similarity)) {
          nearMiss = { track, similarity: comparison.similarity }
        }
      }
    }
    const decision = decideIdentity(snapshot, existing ? asProbe(existing) : null)
    const info = yield* fs.stat(path)
    const id =
      existing?.identity || probe.identityHint || probe.pcmSha256 || path
    const work = yield* readWork(resolved, id)
    const nextWork: WorkRecord = {
      ...work,
      identity: id,
      fingerprint: probe.fingerprint.length ? probe.fingerprint : work.fingerprint,
      pcmSha256: probe.pcmSha256 ?? work.pcmSha256,
      acquired: acquired ?? work.acquired,
    }
    yield* writeWork(resolved, nextWork)

    if (decision.kind === "unplayable") {
      const room = roomForPath(resolved, path) ?? "inbox"
      cache.upsert(
        toTrack({
          path,
          identity: id,
          probe,
          room,
          processed: nextWork.processed,
          keeper: false,
          work: nextWork,
          mtimeMs: info.mtimeMs,
          size: info.size,
          existing: cachedRow,
        }),
      )
      return { kind: "unplayable" as const, path }
    }

    if (decision.kind === "reject-same-format") {
      const drop = decision.dropPath
      const storedAt = yield* moveIntoDuplicates(resolved, drop)
      cache.removePath(drop)
      const keepPath = decision.keepPath === drop ? path : decision.keepPath
      const keepExisting = keepPath === path ? cachedRow : cache.byPath(keepPath)
      const keepProbe = keepPath === path ? probe : yield* identity.probe(keepPath)
      const keepInfo = yield* fs.stat(keepPath)
      const room = roomForPath(resolved, keepPath) ?? "inbox"
      cache.upsert(
        toTrack({
          path: keepPath,
          identity: id,
          probe: keepProbe,
          room,
          processed: nextWork.processed,
          keeper: true,
          work: nextWork,
          mtimeMs: keepInfo.mtimeMs,
          size: keepInfo.size,
          existing: keepExisting,
        }),
      )
      return {
        kind: "rejected-same-format" as const,
        dropped: drop,
        kept: keepPath,
        storedAt,
        reason: decision.reason,
      }
    }

    if (decision.kind === "demote-loser") {
      const loser = decision.loserPath
      const keeperPath = decision.keeperPath
      const loserTrack = cache.byPath(loser)
      const loserTags = loser === path ? tagsFromProbe(probe) : (loserTrack ? asProbe(loserTrack).tags : probe.tags)
      const coldPath = yield* moveIntoRoom(resolved, loser, "cold", loserTags)
      cache.removePath(loser)
      const loserProbe = loser === path ? probe : yield* identity.probe(coldPath)
      const loserInfo = yield* fs.stat(coldPath)
      cache.upsert(
        toTrack({
          path: coldPath,
          identity: id,
          probe: loserProbe,
          room: "cold",
          processed: nextWork.processed,
          keeper: false,
          work: nextWork,
          mtimeMs: loserInfo.mtimeMs,
          size: loserInfo.size,
          existing: loser === path ? cachedRow : loserTrack,
        }),
      )
      const keepPath = keeperPath === loser ? coldPath : keeperPath
      if (keepPath !== coldPath) {
        const keepProbe = keepPath === path ? probe : yield* identity.probe(keepPath)
        const keepInfo = yield* fs.stat(keepPath)
        const room = roomForPath(resolved, keepPath) ?? "inbox"
        cache.upsert(
          toTrack({
            path: keepPath,
            identity: id,
            probe: keepProbe,
            room,
            processed: nextWork.processed,
            keeper: true,
            work: nextWork,
            mtimeMs: keepInfo.mtimeMs,
            size: keepInfo.size,
            existing: keepPath === path ? cachedRow : cache.byPath(keepPath),
          }),
        )
      }
      return {
        kind: "demoted" as const,
        keeper: keepPath,
        loser: coldPath,
        reason: decision.reason,
      }
    }

    const room = roomForPath(resolved, path) ?? "inbox"
    const renamed = yield* Effect.gen(function* () {
      const dest = yield* uniqueDestinationEffect(
        dirname(path),
        formatFilename(resolved.filenamePattern, probe.tags, extname(path).replace(/^\./, "")) ??
          basename(path),
        path,
      )
      if (dest !== path) yield* fs.move(path, dest)
      return dest
    })
    const renamedInfo = yield* fs.stat(renamed)
    cache.removePath(path)
    cache.upsert(
      toTrack({
        path: renamed,
        identity: id,
        probe,
        room: roomForPath(resolved, renamed) ?? room,
        processed: nextWork.processed,
        keeper: true,
        work: nextWork,
        mtimeMs: renamedInfo.mtimeMs,
        size: renamedInfo.size,
        existing: cachedRow,
      }),
    )
    if (nearMiss && !existing) {
      const match = {
        path: renamed,
        candidate: nearMiss.track.path,
        similarity: nearMiss.similarity,
      }
      const store = yield* readNearMisses(resolved)
      if (!shouldReportNearMiss(store, match)) {
        return { kind: "identified" as const, path: renamed, identity: id }
      }
      return {
        kind: "near-miss" as const,
        path: renamed,
        identity: id,
        candidate: nearMiss.track.path,
        similarity: nearMiss.similarity,
        reason: `Possible match of ${basename(nearMiss.track.path)} (${Math.round(nearMiss.similarity * 100)}%). Review before treating them as the same work.`,
      }
    }
    return { kind: "identified" as const, path: renamed, identity: id }
  })

export const formatIdentifySummary = (report: IdentityReport, inboxRemaining: number): string => {
  const core = `Identified ${report.identified.length}, ${report.rejectedSameFormat.length} duplicates, ${inboxRemaining} left`
  const extra: string[] = []
  if (report.unplayable.length) extra.push(`${report.unplayable.length} unplayable`)
  if (report.demotedToCold.length) extra.push(`${report.demotedToCold.length} cold`)
  if (report.nearMisses.length) extra.push(`${report.nearMisses.length} to review`)
  return extra.length ? `${core} · ${extra.join(" · ")}` : core
}

export const formatIdentifyStatus = (report: IdentityReport, inboxRemaining: number): string => {
  const summary = formatIdentifySummary(report, inboxRemaining)
  const first = report.notes[0]
  return first ? `${summary} · ${first}` : summary
}

export const identifyInbox = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  onProgress?: (progress: IndexProgress) => void,
  signal?: AbortSignal,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const files = yield* fs.walkAudio([resolved.inboxPath])
    const report: IdentityReport = {
      identified: [],
      unplayable: [],
      rejectedSameFormat: [],
      demotedToCold: [],
      nearMisses: [],
      notes: [],
    }
    let store = yield* readNearMisses(resolved)
    const total = files.length
    let done = 0
    for (const path of files) {
      yield* checkAbort(signal, "Identify")
      onProgress?.({ done, total, path })
      const result = yield* identifyPath(resolved, cache, path, undefined, { signal })
      if (result.kind === "identified") report.identified.push(result.path)
      if (result.kind === "unplayable") report.unplayable.push(result.path)
      if (result.kind === "rejected-same-format") {
        report.rejectedSameFormat.push(result.dropped)
        if (result.reason) report.notes.push(result.reason)
      }
      if (result.kind === "near-miss") {
        report.nearMisses.push({
          path: result.path,
          candidate: result.candidate,
          similarity: result.similarity,
        })
        report.notes.push(result.reason)
        store = upsertNearMiss(store, {
          path: result.path,
          candidate: result.candidate,
          similarity: result.similarity,
          reason: result.reason,
          status: "pending",
        })
      }
      if (result.kind === "demoted") {
        report.demotedToCold.push(result.loser)
        if (result.reason) report.notes.push(result.reason)
      }
      done += 1
      onProgress?.({ done, total, path })
    }
    yield* writeNearMisses(resolved, store)
    return report
  })

export const resolveNearMiss = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  candidate: string,
  decision: NearMissDecision,
) =>
  Effect.gen(function* () {
    const store = yield* readNearMisses(resolved)
    if (decision === "same") {
      yield* identifyPath(resolved, cache, path, undefined, { treatAsSame: candidate })
    }
    yield* writeNearMisses(resolved, decideNearMiss(store, { path, candidate, similarity: 0 }, decision))
    return decision
  })

/** Inbox-only mtime scan: pick up Finder drops without touching other rooms. */
export const refreshInbox = (resolved: ResolvedSettings, cache: IndexCache) =>
  syncIndex(resolved, cache, { refreshWorks: false, roots: [resolved.inboxPath] })

export const saveMetadata = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  input: MetadataInput,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const current = cache.byPath(path)
    if (!current) return yield* Effect.fail(new TrackNotFound({ path }))
    yield* identity.writeTags(path, input.tags)
    if (input.cover) {
      yield* identity.writeCover(path, input.cover.mime, input.cover.bytes)
    }
    const dest = yield* uniqueDestinationEffect(
      dirname(path),
      formatFilename(resolved.filenamePattern, input.tags, extname(path).replace(/^\./, "")) ??
        basename(path),
      path,
    )
    if (dest !== path) yield* fs.move(path, dest)
    const work = yield* readWork(resolved, current.identity)
    yield* writeWork(resolved, { ...work, fields: input.fields })
    const probe = yield* identity.probe(dest)
    const info = yield* fs.stat(dest)
    cache.removePath(path)
    cache.upsert(
      toTrack({
        path: dest,
        identity: current.identity,
        probe,
        room: roomForPath(resolved, dest) ?? current.room,
        processed: work.processed,
        keeper: current.keeper,
        work: { ...work, fields: input.fields },
        mtimeMs: info.mtimeMs,
        size: info.size,
        existing: current,
      }),
    )
    return dest
  })

/** Persist BPM / key in the SQLite cache only. Never writes audio tags. */
export const saveLibraryFields = (cache: IndexCache, path: string, input: LibraryFieldDraft) => {
  const current = cache.byPath(path)
  if (!current) return null
  const next = applyLibraryFieldEdits(current, input)
  cache.upsert(next)
  return next
}

export const markProcessed = (resolved: ResolvedSettings, cache: IndexCache, path: string) =>
  Effect.gen(function* () {
    const current = cache.byPath(path)
    if (!current) return yield* Effect.fail(new TrackNotFound({ path }))
    const work = yield* readWork(resolved, current.identity)
    const processed: WorkRecord = { ...work, processed: true }
    yield* writeWork(resolved, processed)
    const dest = yield* moveIntoRoom(resolved, path, "collection", asProbe(current).tags)
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const probe = yield* identity.probe(dest)
    const info = yield* fs.stat(dest)
    cache.removePath(path)
    cache.upsert(
      toTrack({
        path: dest,
        identity: current.identity,
        probe,
        room: "collection",
        processed: true,
        keeper: true,
        work: processed,
        mtimeMs: info.mtimeMs,
        size: info.size,
        existing: current,
      }),
    )
    return dest
  })

export const setDjLibrary = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  on: boolean,
) =>
  Effect.gen(function* () {
    const current = cache.byPath(path)
    if (!current) return yield* Effect.fail(new TrackNotFound({ path }))
    if (on && !resolved.djLibraryPath) {
      return yield* Effect.fail(new DjLibraryPathMissing())
    }
    if (on && !current.processed) {
      return yield* Effect.fail(new NotProcessed({ path }))
    }
    const room: Room = on ? "dj" : "collection"
    const dest = yield* moveIntoRoom(resolved, path, room, asProbe(current).tags)
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const probe = yield* identity.probe(dest)
    const info = yield* fs.stat(dest)
    const work = yield* readWork(resolved, current.identity)
    cache.removePath(path)
    cache.upsert(
      toTrack({
        path: dest,
        identity: current.identity,
        probe,
        room,
        processed: true,
        keeper: true,
        work,
        mtimeMs: info.mtimeMs,
        size: info.size,
        existing: current,
      }),
    )
    return dest
  })

export type TrashUnplayableResult = {
  trashed: boolean
  path: string
  trashedPath: string | null
}

/** Moves a library file to the OS Trash only after an explicit confirmation. */
export const deleteUnplayable = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  confirmation: { confirmed: boolean },
) =>
  Effect.gen(function* () {
    const current = cache.byPath(path)
    if (!current) return yield* Effect.fail(new TrackNotFound({ path }))
    if (!confirmation.confirmed) {
      return { trashed: false, path, trashedPath: null } satisfies TrashUnplayableResult
    }
    if (roomForPath(resolved, path) === null) {
      return yield* Effect.fail(new TrackNotFound({ path }))
    }
    const fs = yield* MuseFs
    const trashedPath = yield* fs.trash(path)
    cache.removePath(path)
    return { trashed: true, path, trashedPath } satisfies TrashUnplayableResult
  })

/** Manual room move. Identity and processed stay; the file remains recoverable. */
export const relocateToRoom = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  path: string,
  room: Room,
) =>
  Effect.gen(function* () {
    const current = cache.byPath(path)
    if (!current) return yield* Effect.fail(new TrackNotFound({ path }))
    if (room === "dj") {
      if (!resolved.djLibraryPath) return yield* Effect.fail(new DjLibraryPathMissing())
      if (!current.processed) return yield* Effect.fail(new NotProcessed({ path }))
    }
    if (current.room === room) return path
    const dest = yield* moveIntoRoom(resolved, path, room, asProbe(current).tags)
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    const probe = yield* identity.probe(dest)
    const info = yield* fs.stat(dest)
    const work = yield* readWork(resolved, current.identity)
    cache.removePath(path)
    cache.upsert(
      toTrack({
        path: dest,
        identity: current.identity,
        probe,
        room,
        processed: current.processed || room === "collection" || room === "dj",
        keeper: room !== "cold",
        work,
        mtimeMs: info.mtimeMs,
        size: info.size,
        existing: current,
      }),
    )
    return dest
  })

export const moveToCold = (resolved: ResolvedSettings, cache: IndexCache, path: string) =>
  relocateToRoom(resolved, cache, path, "cold")

export type RestoreTrashResult = {
  path: string
  restored: boolean
}

/** Put a trashed file back at its old library path (or a unique sibling). */
export const restoreFromTrash = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  originalPath: string,
  trashedPath: string,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const identity = yield* IdentityEngine
    if (!(yield* fs.exists(trashedPath))) {
      return yield* Effect.fail(new TrackNotFound({ path: trashedPath }))
    }
    yield* fs.mkdirp(dirname(originalPath))
    const dest = yield* uniqueDestinationEffect(dirname(originalPath), basename(originalPath), trashedPath)
    if (dest !== trashedPath) yield* fs.move(trashedPath, dest)
    const probe = yield* identity.probe(dest)
    const info = yield* fs.stat(dest)
    const room = roomForPath(resolved, dest) ?? "inbox"
    const id = probe.identityHint || probe.pcmSha256 || dest
    const work = yield* readWork(resolved, id)
    cache.upsert(
      toTrack({
        path: dest,
        identity: id,
        probe,
        room,
        processed: work.processed,
        keeper: room !== "cold",
        work,
        mtimeMs: info.mtimeMs,
        size: info.size,
      }),
    )
    return { path: dest, restored: true } satisfies RestoreTrashResult
  })

export const ingestUrl = (
  resolved: ResolvedSettings,
  cache: IndexCache,
  url: string,
  signal?: AbortSignal,
) =>
  Effect.gen(function* () {
    yield* checkAbort(signal, "Download")
    const downloader = yield* Downloader
    const identity = yield* IdentityEngine
    const downloaded = yield* downloader.downloadToInbox(url, resolved.inboxPath, signal)
    const cover = yield* Effect.tryPromise({
      try: () =>
        attachDownloadedCover(downloaded.path, {
          writeCover: (path, mime, bytes) => Effect.runPromise(identity.writeCover(path, mime, bytes)),
        }),
      catch: () => ({
        embedded: false,
        sidecar: findDownloadedThumbnail(downloaded.path),
        note: "Cover could not be attached",
      }),
    })
    const result = yield* identifyPath(resolved, cache, downloaded.path, {
      kind: "ytdlp",
      receipt: downloaded.receipt,
      url: downloaded.url,
    })
    relocateSidecar(downloaded.path, survivingIngestPath(result, downloaded.path))
    return { ...result, coverNote: cover.note, coverEmbedded: cover.embedded }
  })

export const schemaFields = (resolved: ResolvedSettings) => readSchema(resolved)

export const addField = (resolved: ResolvedSettings, field: SchemaField) =>
  addSchemaField(resolved, field)

export { readSchema, addSchemaField, removeSchemaField }
