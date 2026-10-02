import { Effect, Layer } from "effect"
import {
  addSchemaField,
  deleteUnplayable,
  identifyInbox,
  ingestUrl,
  loadAppSettings,
  markProcessed,
  MuseFsLive,
  NativeIdentityLive,
  openResolved,
  readSchema,
  rebuildIndex,
  removeSchemaField,
  saveAppSettings,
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
  type Room,
  type SchemaField,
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

  tracks(room: Room): TrackRecord[] {
    return this.cache.forView(room)
  }

  async rebuild(): Promise<TrackRecord[]> {
    return run(rebuildIndex(this.settings, this.cache))
  }

  async identifyInbox() {
    return run(identifyInbox(this.settings, this.cache))
  }

  async saveMetadata(path: string, input: MetadataInput) {
    return run(saveMetadata(this.settings, this.cache, path, input))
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

  async ingest(url: string) {
    return run(ingestUrl(this.settings, this.cache, url))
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

export const openSession = async (settings: AppSettings): Promise<MuseSession> => {
  const opened = await run(openResolved(settings))
  const session = new MuseSession(opened.settings, opened.cache)
  await session.rebuild()
  return session
}

export { loadAppSettings, saveAppSettings }
