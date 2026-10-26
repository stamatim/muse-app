import { Effect, Layer } from "effect"
import {
  addSchemaField,
  deleteUnplayable,
  identifyInbox,
  identifyPath,
  ingestUrl,
  readNearMisses,
  resolveNearMiss,
  markProcessed,
  moveToCold,
  MuseFsLive,
  NativeIdentityLive,
  openResolved,
  readSchema,
  rebuildIndex,
  refreshInbox,
  relocateToRoom,
  removeSchemaField,
  restoreFromTrash,
  syncIndex,
  saveLibraryFields,
  saveMetadata,
  setDjLibrary,
  type AppSettings,
  type IndexCache,
  type MetadataInput,
  type MuseSchema,
  Downloader,
  IdentityEngine,
  MuseFs,
  type ResolvedSettings,
  type IndexProgress,
  type IndexSyncReport,
  type NearMissDecision,
  type Room,
  type SchemaField,
  type LibraryFieldDraft,
  type TrackQuery,
  type TrackRecord,
  YtDlpLive,
} from "@muse/domain"

const live = Layer.mergeAll(MuseFsLive, NativeIdentityLive, YtDlpLive)

const run = <A, E>(effect: Effect.Effect<A, E, MuseFs | IdentityEngine | Downloader>) =>
  Effect.runPromise(effect.pipe(Effect.provide(live)))

export class MuseSession {
  constructor(
    readonly settings: ResolvedSettings,
    readonly cache: IndexCache,
  ) {}

  tracks(room: Room, query?: TrackQuery): TrackRecord[] {
    return this.cache.forView(room, query)
  }

  count(room: Room): number {
    return this.cache.countForView(room)
  }

  allTracks(): TrackRecord[] {
    return this.cache.allList()
  }

  private asReport = (result: IndexSyncReport): IndexSyncReport => ({
    mode: result.mode,
    added: result.added,
    updated: result.updated,
    removed: result.removed,
    unchanged: result.unchanged,
    probed: result.probed,
  })

  /** Cheap open-path refresh: reuse the cache, decode only new or changed files. */
  async sync(onProgress?: (progress: IndexProgress) => void, signal?: AbortSignal): Promise<IndexSyncReport> {
    return this.asReport(await run(syncIndex(this.settings, this.cache, { onProgress, signal })))
  }

  /** Inbox-only mtime scan for Finder drops. Does not touch other rooms. */
  async refreshInbox(): Promise<IndexSyncReport> {
    return this.asReport(await run(refreshInbox(this.settings, this.cache)))
  }

  /** Explicit full rebuild: re-decode every file. */
  async rebuild(onProgress?: (progress: IndexProgress) => void, signal?: AbortSignal): Promise<TrackRecord[]> {
    return run(rebuildIndex(this.settings, this.cache, onProgress, signal))
  }

  async identifyInbox(onProgress?: (progress: IndexProgress) => void, signal?: AbortSignal) {
    return run(identifyInbox(this.settings, this.cache, onProgress, signal))
  }

  async identifyPath(path: string) {
    return run(identifyPath(this.settings, this.cache, path))
  }

  async moveToCold(path: string) {
    return run(moveToCold(this.settings, this.cache, path))
  }

  async relocateToRoom(path: string, room: Room) {
    return run(relocateToRoom(this.settings, this.cache, path, room))
  }

  async restoreFromTrash(originalPath: string, trashedPath: string) {
    return run(restoreFromTrash(this.settings, this.cache, originalPath, trashedPath))
  }

  async saveMetadata(path: string, input: MetadataInput) {
    return run(saveMetadata(this.settings, this.cache, path, input))
  }

  /** BPM / key stay in the cache. Never written back to the audio file. */
  saveLibraryFields(path: string, input: LibraryFieldDraft) {
    return saveLibraryFields(this.cache, path, input)
  }

  schemaVersion(): number {
    return this.cache.schemaVersion
  }

  async markProcessed(path: string) {
    return run(markProcessed(this.settings, this.cache, path))
  }

  async setDjLibrary(path: string, on: boolean) {
    return run(setDjLibrary(this.settings, this.cache, path, on))
  }

  async deleteUnplayable(path: string, confirmation: { confirmed: boolean }) {
    return run(deleteUnplayable(this.settings, this.cache, path, confirmation))
  }

  async ingest(url: string, signal?: AbortSignal) {
    return run(ingestUrl(this.settings, this.cache, url, signal))
  }

  async nearMisses() {
    return run(readNearMisses(this.settings))
  }

  async resolveNearMiss(path: string, candidate: string, decision: NearMissDecision) {
    return run(resolveNearMiss(this.settings, this.cache, path, candidate, decision))
  }

  async addField(field: SchemaField) {
    return run(addSchemaField(this.settings, field))
  }

  async removeField(key: string) {
    return run(removeSchemaField(this.settings, key))
  }

  async schema(): Promise<MuseSchema> {
    return run(readSchema(this.settings))
  }
}

/** Open the vault cache without waiting for a disk walk. Call `session.sync` in the background. */
export const openSession = async (settings: AppSettings): Promise<MuseSession> => {
  const opened = await run(openResolved(settings))
  return new MuseSession(opened.settings, opened.cache)
}

export {
  flushAppSettings,
  loadAppSettings,
  loadPlayQueue,
  readAppSettings,
  saveAppSettings,
  savePlayQueue,
  SettingsCorrupt,
} from "@muse/domain"
