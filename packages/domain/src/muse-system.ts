import { Effect, Schema, Semaphore } from "effect"
import { join } from "node:path"
import { type Source, SOURCES, TAG_FIELDS, type TagEdits, type TagField } from "@muse/contract"
import { parse, parseDocument, stringify } from "yaml"

import { CatalogRecord } from "./catalog-record.ts"
import { FileIoFailed } from "./errors.ts"
import { MuseFs } from "./fs.ts"
import type { MuseSchema, ResolvedSettings, SchemaField, WorkRecord } from "./types.ts"

const emptySchema = (): MuseSchema => ({ fields: [] })

const emptyWork = (identity: string): WorkRecord => ({
  identity,
  fingerprint: [],
  processed: false,
  fields: {},
})

const workPath = (settings: ResolvedSettings, identity: string): string => join(settings.worksDir, `${identity}.yaml`)

export const ensureMuseSystem = (settings: ResolvedSettings) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    yield* fs.mkdirp(settings.museDir)
    yield* fs.mkdirp(settings.worksDir)
    if (!(yield* fs.exists(settings.schemaPath))) {
      yield* fs.writeText(settings.schemaPath, stringify(emptySchema()))
    }
  })

export const readSchema = (settings: ResolvedSettings) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    if (!(yield* fs.exists(settings.schemaPath))) return emptySchema()
    const raw = yield* fs.readText(settings.schemaPath)
    const parsed = parse(raw) as Partial<MuseSchema> | null
    return { fields: Array.isArray(parsed?.fields) ? parsed.fields : [] }
  })

export const writeSchema = (settings: ResolvedSettings, schema: MuseSchema) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    yield* fs.mkdirp(settings.museDir)
    yield* fs.writeText(settings.schemaPath, stringify({ fields: schema.fields }))
  })

export const addSchemaField = (settings: ResolvedSettings, field: SchemaField) =>
  Effect.gen(function* () {
    const schema = yield* readSchema(settings)
    const key = field.key.trim()
    if (!key) return schema
    const next = {
      fields: [...schema.fields.filter((item) => item.key !== key), { ...field, key }],
    }
    yield* writeSchema(settings, next)
    return next
  })

export const removeSchemaField = (settings: ResolvedSettings, key: string) =>
  Effect.gen(function* () {
    const schema = yield* readSchema(settings)
    const next = { fields: schema.fields.filter((item) => item.key !== key) }
    yield* writeSchema(settings, next)
    return next
  })

export const readWork = (settings: ResolvedSettings, identity: string) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const path = workPath(settings, identity)
    if (!(yield* fs.exists(path))) return emptyWork(identity)
    const raw = yield* fs.readText(path)
    const parsed = (parse(raw) ?? {}) as Partial<WorkRecord>
    return {
      identity,
      fingerprint: Array.isArray(parsed.fingerprint) ? parsed.fingerprint : [],
      pcmSha256: parsed.pcmSha256 ?? null,
      processed: Boolean(parsed.processed),
      acquired: parsed.acquired ?? null,
      fields: parsed.fields && typeof parsed.fields === "object" ? parsed.fields : {},
      ...(parsed.sources ? { sources: parsed.sources } : {}),
    } satisfies WorkRecord
  })

export const writeWork = (settings: ResolvedSettings, work: WorkRecord) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    yield* fs.mkdirp(settings.worksDir)
    const body: WorkRecord = {
      identity: work.identity,
      fingerprint: work.fingerprint,
      pcmSha256: work.pcmSha256 ?? null,
      processed: work.processed,
      acquired: work.acquired ?? null,
      fields: work.fields ?? {},
      ...(work.sources ? { sources: work.sources } : {}),
    }
    yield* fs.writeText(workPath(settings, work.identity), stringify(body))
  })

export const listWorks = (settings: ResolvedSettings) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    if (!(yield* fs.exists(settings.worksDir))) return [] as WorkRecord[]
    const names = yield* fs.readDir(settings.worksDir)
    const works: WorkRecord[] = []
    for (const name of names) {
      if (!name.endsWith(".yaml")) continue
      const identity = name.replace(/\.yaml$/, "")
      works.push(yield* readWork(settings, identity))
    }
    return works
  })

const locks = new WeakMap<MuseFs["Service"], Semaphore.Semaphore>()

/** One change to these files at a time, or one would be lost to another that read the file before it. */
const alone = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  Effect.flatMap(MuseFs, (fs) => {
    const lock = locks.get(fs) ?? Semaphore.makeUnsafe(1)
    locks.set(fs, lock)
    return lock.withPermits(1)(change)
  })

const isSource = (value: unknown): value is Source => SOURCES.includes(value as Source)

/** The Source recorded for each format of a Work. Anything else in the file is ignored. */
export const readSources = (settings: ResolvedSettings, identity: string) =>
  Effect.gen(function* () {
    const { document } = yield* openWork(settings, identity)
    const sources = (document.toJS() as { sources?: unknown } | null)?.sources
    const entries = sources && typeof sources === "object" ? Object.entries(sources) : []
    return Object.fromEntries(entries.filter((entry): entry is [string, Source] => isSource(entry[1])))
  })

/** Records one Source and keeps everything else in the file, comments and unknown fields included. */
export const rememberSource = (settings: ResolvedSettings, identity: string, format: string, source: Source) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const { document, path } = yield* openWork(settings, identity)
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    const current = document.get("sources")
    if (!current || typeof current !== "object") document.set("sources", document.createNode({}))
    document.setIn(["sources", format], source)
    yield* fs.writeAtomic(path, document.toString())
  }).pipe(alone)

const textsIn = (document: { toJS(): unknown }, field: string): readonly string[] => {
  const list = (document.toJS() as Record<string, unknown> | null)?.[field]
  return Array.isArray(list) ? list.filter((item) => typeof item === "string") : []
}

const leftAlone = (document: { toJS(): unknown }): readonly string[] => textsIn(document, "leaveAlone")

/** Puts a text in one of a Work's lists, or takes it out. Writes only when something changes. */
const setListed = (settings: ResolvedSettings, identity: string, field: string, item: string, on: boolean) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const { document, path: file } = yield* openWork(settings, identity)
    const now = textsIn(document, field)
    if (now.includes(item) === on) return
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    const next = on ? [...now, item] : now.filter((other) => other !== item)
    if (next.length > 0) document.set(field, document.createNode(next))
    else document.delete(field)
    yield* fs.writeAtomic(file, document.toString())
  }).pipe(alone)

/** The Inbox paths of a Work that the user put there, so Muse never moves them on its own. */
export const readLeaveAlone = (settings: ResolvedSettings, identity: string) =>
  Effect.map(openWork(settings, identity), ({ document }) => leftAlone(document))

export const setLeaveAlone = (settings: ResolvedSettings, identity: string, path: string, on: boolean) =>
  setListed(settings, identity, "leaveAlone", path, on)

/** The tags of a Work that the user set or, with null, cleared. Anything else in the file is ignored. */
export const readEdits = (settings: ResolvedSettings, identity: string) =>
  Effect.map(openWork(settings, identity), ({ document }) => editsIn(document))

const editsIn = (document: { toJS(): unknown }): TagEdits => {
  const edits = (document.toJS() as { edits?: unknown } | null)?.edits
  const entries = edits && typeof edits === "object" ? Object.entries(edits) : []
  return Object.fromEntries(
    entries.flatMap(([field, value]) => {
      if (!TAG_FIELDS.includes(field as TagField)) return []
      // A year written by hand is a number.
      if (typeof value === "number") return [[field, String(value)]]
      return value === null || typeof value === "string" ? [[field, value]] : []
    }),
  )
}

/** Makes these fields' edits what `next` says, or no edit at all, and keeps everything else in the file. */
export const setEdits = (settings: ResolvedSettings, identity: string, fields: readonly TagField[], next: TagEdits) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const now = yield* readEdits(settings, identity)
    if (fields.every((field) => field in now === field in next && now[field] === next[field])) return
    const { document, path } = yield* openWork(settings, identity)
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    const current = document.get("edits")
    if (!current || typeof current !== "object") document.set("edits", document.createNode({}))
    for (const field of fields) {
      if (field in next) document.setIn(["edits", field], next[field])
      else document.deleteIn(["edits", field])
    }
    if (Object.keys((document.toJS() as { edits: object }).edits).length === 0) document.delete("edits")
    yield* fs.writeAtomic(path, document.toString())
  }).pipe(alone)

/** What the user said of a Version link card: this Work is a newer Version of that one, or another track. */
export type VersionLink = "linked" | "separate"

const isVersionLink = (value: unknown): value is VersionLink => value === "linked" || value === "separate"

/** The Works this one was linked to as a newer Version, or kept apart from, by their identity. */
export const readVersionLinks = (settings: ResolvedSettings, identity: string) =>
  Effect.map(openWork(settings, identity), ({ document }) => {
    const versions = (document.toJS() as { versions?: unknown } | null)?.versions
    const entries = versions && typeof versions === "object" ? Object.entries(versions) : []
    return Object.fromEntries(
      entries.filter((entry): entry is [string, VersionLink] => isVersionLink(entry[1])),
    ) as Readonly<Record<string, VersionLink>>
  })

/** Null forgets what was said. Keeps everything else in the file. */
export const setVersionLink = (settings: ResolvedSettings, identity: string, of: string, link: VersionLink | null) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    if (((yield* readVersionLinks(settings, identity))[of] ?? null) === link) return
    const { document, path } = yield* openWork(settings, identity)
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    const current = document.get("versions")
    if (!current || typeof current !== "object") document.set("versions", document.createNode({}))
    if (link) document.setIn(["versions", of], link)
    else document.deleteIn(["versions", of])
    if (Object.keys((document.toJS() as { versions: object }).versions).length === 0) document.delete("versions")
    yield* fs.writeAtomic(path, document.toString())
  }).pipe(alone)

const decodeRecord = Schema.decodeUnknownEffect(CatalogRecord)

/** Everything a Work's file says that a track's tags and cover depend on. */
export type WorkSaid = {
  readonly edits: TagEdits
  readonly beatport: CatalogRecord | null
  /** What Spotify said, for a Downtify track (#64). It never has candidates. */
  readonly spotify: CatalogRecord | null
  /** The formats whose cover the user chose, so no catalog may replace it. */
  readonly ownCovers: readonly string[]
}

/** A year written by hand is a number, and no reason to lose the rest of the record. */
const withTextTags = (record: unknown): unknown =>
  JSON.parse(JSON.stringify(record), function (this: unknown, key, value: unknown) {
    return TAG_FIELDS.includes(key as TagField) && typeof value === "number" ? String(value) : value
  })

export const readSaid = (settings: ResolvedSettings, identity: string) =>
  Effect.gen(function* () {
    const { document } = yield* openWork(settings, identity)
    const said = (document.toJS() ?? {}) as Partial<Record<RecordedCatalog, unknown>>
    const recordOf = (catalog: RecordedCatalog) => {
      const found = said[catalog]
      return found
        ? decodeRecord(withTextTags(found)).pipe(
            Effect.tapError((error) => Effect.logWarning(`What ${catalog} said of ${identity}`, error)),
            Effect.catch(() => Effect.succeed(null)),
          )
        : Effect.succeed(null)
    }
    return {
      edits: editsIn(document),
      beatport: yield* recordOf("beatport"),
      spotify: yield* recordOf("spotify"),
      ownCovers: textsIn(document, "ownCovers"),
    } satisfies WorkSaid
  })

/** The catalogs whose answers a Work's file keeps. */
export type RecordedCatalog = "beatport" | "spotify"

/** Keeps everything else in the file. */
export const setCatalogRecord = (
  settings: ResolvedSettings,
  identity: string,
  catalog: RecordedCatalog,
  record: CatalogRecord | null,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const { document, path } = yield* openWork(settings, identity)
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    if (record) document.set(catalog, document.createNode(record))
    else if (!document.delete(catalog)) return
    yield* fs.writeAtomic(path, document.toString())
  }).pipe(alone)

export const setOwnCover = (settings: ResolvedSettings, identity: string, format: string, isOwn: boolean) =>
  setListed(settings, identity, "ownCovers", format, isOwn)

const openWork = (settings: ResolvedSettings, identity: string) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const path = workPath(settings, identity)
    const document = parseDocument((yield* fs.exists(path)) ? yield* fs.readText(path) : "")
    const shape: unknown = document.errors.length === 0 ? document.toJS() : undefined
    if (shape !== null && (typeof shape !== "object" || Array.isArray(shape))) {
      return yield* new FileIoFailed({ op: "parse", path, cause: document.errors[0]?.message ?? "not a YAML mapping" })
    }
    return { document, path }
  })
