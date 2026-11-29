import { SqliteClient } from "@effect/sql-sqlite-bun"
import { Effect, Exit, Scope } from "effect"
import { Reactivity } from "effect/reactivity"

import { MuseFs } from "./fs.ts"

/** What one decode of a file told us. Valid while its size and modified time are unchanged. */
export type CachedRead = {
  readonly path: string
  readonly size: number
  readonly mtimeMs: number
  readonly identity: string
  readonly playable: boolean
  readonly unplayableReason: string | null
  readonly format: string
  readonly title: string | null
  readonly artist: string | null
  readonly durationSecs: number
}

type Row = Omit<CachedRead, "playable"> & { readonly playable: number }

/** The old app's caches are 0. Any other number than this is thrown away and rebuilt (ADR-0006). */
const SCHEMA = 100

const openAt = (filename: string) =>
  Effect.gen(function* () {
    const sql = yield* SqliteClient.make({ filename })
    const version = yield* sql.unsafe<{ user_version: number }>("PRAGMA user_version")
    const tables = yield* sql.unsafe<{ n: number }>("SELECT count(*) AS n FROM sqlite_master")
    const fresh = (tables[0]?.n ?? 0) === 0
    if (!fresh && version[0]?.user_version !== SCHEMA) return yield* Effect.fail("another schema" as const)
    if (fresh) {
      yield* sql.unsafe(`CREATE TABLE reads (
        path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtimeMs REAL NOT NULL, identity TEXT NOT NULL,
        playable INTEGER NOT NULL, unplayableReason TEXT, format TEXT NOT NULL,
        title TEXT, artist TEXT, durationSecs REAL NOT NULL
      )`)
      yield* sql.unsafe(`PRAGMA user_version = ${SCHEMA}`)
    }
    return sql
  })

/** Opens in a scope of its own, so a failed attempt lets go of the file before it is deleted. */
const attempt = (filename: string) =>
  Effect.gen(function* () {
    const parent = yield* Effect.scope
    const scope = yield* Scope.fork(parent)
    return yield* openAt(filename).pipe(
      Scope.provide(scope),
      Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Scope.close(scope, exit))),
      Effect.catchCause((cause) => Effect.fail(cause)),
    )
  })

/** Never fails to open: a cache that can't be read is deleted, and one that can't be written lives in memory. */
export const openTrackCache = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const discard = Effect.forEach(["", "-wal", "-shm", "-journal"], (suffix) => fs.remove(path + suffix), {
      discard: true,
    }).pipe(Effect.ignore)
    const sql = yield* attempt(path).pipe(
      Effect.catch(() => Effect.andThen(discard, attempt(path))),
      Effect.catch((cause) =>
        Effect.andThen(Effect.logWarning("Using an in-memory cache", cause), openAt(":memory:").pipe(Effect.orDie)),
      ),
    )
    /** Losing a cache write costs one re-read, so it is never worth failing for. */
    const forgiving = <A, E>(effect: Effect.Effect<A, E>, fallback: A) =>
      effect.pipe(
        Effect.tapCause((cause) => Effect.logWarning("Cache", cause)),
        Effect.catch(() => Effect.succeed(fallback)),
      )

    return {
      all: forgiving(
        Effect.map(sql<Row>`SELECT * FROM reads`, (rows): readonly CachedRead[] =>
          rows.map((row) => ({ ...row, playable: row.playable === 1 })),
        ),
        [],
      ),
      put: (read: CachedRead) =>
        forgiving(
          Effect.asVoid(sql`INSERT OR REPLACE INTO reads ${sql.insert({ ...read, playable: read.playable ? 1 : 0 })}`),
          undefined,
        ),
      remove: (path: string) => forgiving(Effect.asVoid(sql`DELETE FROM reads WHERE path = ${path}`), undefined),
    }
  }).pipe(Effect.provide(Reactivity.layer))

export type TrackCache = Effect.Success<ReturnType<typeof openTrackCache>>
