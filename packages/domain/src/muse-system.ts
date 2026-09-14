import { Effect } from "effect"
import { join } from "node:path"
import { parse, stringify } from "yaml"

import { MuseFs } from "./fs.ts"
import type { MuseSchema, ResolvedSettings, SchemaField, WorkRecord } from "./types.ts"

const emptySchema = (): MuseSchema => ({ fields: [] })

const emptyWork = (identity: string): WorkRecord => ({
  identity,
  fingerprint: [],
  processed: false,
  fields: {},
})

const workPath = (settings: ResolvedSettings, identity: string): string =>
  join(settings.worksDir, `${identity}.yaml`)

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
