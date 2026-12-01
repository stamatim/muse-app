import { Effect } from "effect"
import { join } from "node:path"
import { type Source, SOURCES, TAG_FIELDS, type TagEdits, type TagField } from "@muse/contract"
import { parse, parseDocument, stringify } from "yaml"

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
  })

const leftAlone = (document: { toJS(): unknown }): readonly string[] => {
  const paths = (document.toJS() as { leaveAlone?: unknown } | null)?.leaveAlone
  return Array.isArray(paths) ? paths.filter((path) => typeof path === "string") : []
}

/** The Inbox paths of a Work that the user put there, so Muse never moves them on its own. */
export const readLeaveAlone = (settings: ResolvedSettings, identity: string) =>
  Effect.map(openWork(settings, identity), ({ document }) => leftAlone(document))

/** Keeps everything else in the file, and writes only when something changes. */
export const setLeaveAlone = (settings: ResolvedSettings, identity: string, path: string, on: boolean) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const { document, path: file } = yield* openWork(settings, identity)
    const now = leftAlone(document)
    if (now.includes(path) === on) return
    if (document.contents === null) document.contents = document.createNode({ identity }) as never
    const next = on ? [...now, path] : now.filter((other) => other !== path)
    if (next.length > 0) document.set("leaveAlone", document.createNode(next))
    else document.delete("leaveAlone")
    yield* fs.writeAtomic(file, document.toString())
  })

/** The tags of a Work that the user set or, with null, cleared. Anything else in the file is ignored. */
export const readEdits = (settings: ResolvedSettings, identity: string) =>
  Effect.map(openWork(settings, identity), ({ document }): TagEdits => {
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
  })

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
  })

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
