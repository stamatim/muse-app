import { SqliteClient } from "@effect/sql-sqlite-bun"
import { Clock, Effect, Exit, Scope } from "effect"
import { Reactivity } from "effect/reactivity"
import type { TrackTags } from "@muse/contract"

import { MuseFs } from "./fs.ts"
import type { CoverState } from "./required-fields.ts"

/** What one decode of a file told us. Valid while its size and modified time are unchanged. */
export type CachedRead = {
  readonly path: string
  readonly size: number
  readonly mtimeMs: number
  readonly identity: string
  /** SHA-256 of the decoded samples. Empty when the file won't decode. */
  readonly pcm: string
  readonly playable: boolean
  readonly unplayableReason: string | null
  readonly format: string
  readonly tags: TrackTags
  readonly cover: CoverState
  readonly durationSecs: number
  /** The Spotify track a downloader said the file is (#64). */
  readonly spotifyId: string | null
}

type Row = Omit<CachedRead, "playable" | "tags" | "cover"> & {
  readonly playable: number
  readonly tags: string
  readonly cover: string
}

const toRow = (read: CachedRead): Row => ({
  ...read,
  playable: read.playable ? 1 : 0,
  tags: JSON.stringify(read.tags),
  cover: JSON.stringify(read.cover),
})

const fromRow = (row: Row): CachedRead => ({
  ...row,
  playable: row.playable === 1,
  tags: JSON.parse(row.tags) as TrackTags,
  cover: JSON.parse(row.cover) as CoverState,
})

/** The old app's caches are 0. Any other number than this is thrown away and rebuilt (ADR-0006). */
const SCHEMA = 104

const openAt = (filename: string) =>
  Effect.gen(function* () {
    const sql = yield* SqliteClient.make({ filename })
    const version = yield* sql.unsafe<{ user_version: number }>("PRAGMA user_version")
    const tables = yield* sql.unsafe<{ n: number }>("SELECT count(*) AS n FROM sqlite_master")
    const fresh = (tables[0]?.n ?? 0) === 0
    if (!fresh && version[0]?.user_version !== SCHEMA) return yield* Effect.fail("another schema" as const)
    if (fresh) {
      yield* sql.unsafe(`CREATE TABLE reads (
        path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtimeMs REAL NOT NULL, identity TEXT NOT NULL, pcm TEXT NOT NULL,
        playable INTEGER NOT NULL, unplayableReason TEXT, format TEXT NOT NULL,
        tags TEXT NOT NULL, cover TEXT NOT NULL, durationSecs REAL NOT NULL, spotifyId TEXT
      )`)
      // An identity is a hash of its fingerprint, so a fingerprint is never out of date.
      yield* sql.unsafe("CREATE TABLE fingerprints (identity TEXT PRIMARY KEY, items BLOB NOT NULL)")
      yield* sql.unsafe(`PRAGMA user_version = ${SCHEMA}`)
    }
    // Not part of `reads`, so a change there doesn't make every file look new.
    yield* sql.unsafe("CREATE TABLE IF NOT EXISTS since (path TEXT PRIMARY KEY, at REAL NOT NULL)")
    yield* sql.unsafe("CREATE TABLE IF NOT EXISTS covers (url TEXT PRIMARY KEY, bytes BLOB NOT NULL, at REAL NOT NULL)")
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

/** A catalog's cover this old is downloaded again if it is still needed. */
const COVERS_KEPT_MILLIS = 14 * 24 * 60 * 60 * 1000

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

    yield* forgiving(
      Effect.asVoid(sql`DELETE FROM fingerprints WHERE identity NOT IN (SELECT identity FROM reads)`),
      undefined,
    )

    yield* forgiving(Effect.asVoid(sql`DELETE FROM since WHERE path NOT IN (SELECT path FROM reads)`), undefined)
    const now = yield* Clock.currentTimeMillis
    yield* forgiving(Effect.asVoid(sql`INSERT OR IGNORE INTO since SELECT path, ${now} FROM reads`), undefined)

    yield* forgiving(Effect.asVoid(sql`DELETE FROM covers WHERE at < ${now - COVERS_KEPT_MILLIS}`), undefined)

    return {
      /** A catalog's cover, by its address. */
      cover: (url: string) =>
        forgiving(
          Effect.map(
            sql<{ bytes: Uint8Array }>`SELECT bytes FROM covers WHERE url = ${url}`,
            ([row]): Uint8Array | null => (row ? new Uint8Array(row.bytes) : null),
          ),
          null,
        ),
      hasCover: (url: string) =>
        forgiving(
          Effect.map(sql`SELECT 1 FROM covers WHERE url = ${url}`, (rows) => rows.length > 0),
          false,
        ),
      keepCover: (url: string, bytes: Uint8Array) =>
        Effect.flatMap(Clock.currentTimeMillis, (at) =>
          forgiving(Effect.asVoid(sql`INSERT OR REPLACE INTO covers ${sql.insert({ url, bytes, at })}`), undefined),
        ),
      /** When each path was first seen. */
      since: forgiving(
        Effect.map(
          sql<{ path: string; at: number }>`SELECT * FROM since`,
          (rows) => new Map(rows.map(({ path, at }) => [path, at])),
        ),
        new Map<string, number>(),
      ),
      keepSince: (path: string, at: number) =>
        forgiving(Effect.asVoid(sql`INSERT OR REPLACE INTO since ${sql.insert({ path, at })}`), undefined),
      /** Kept out of `all`: ten thousand tracks' worth would fill a hundred megabytes of memory. */
      fingerprint: (identity: string) =>
        forgiving(
          Effect.map(
            sql<{ items: Uint8Array }>`SELECT items FROM fingerprints WHERE identity = ${identity}`,
            ([row]): Uint32Array | null => (row ? new Uint32Array(new Uint8Array(row.items).buffer) : null),
          ),
          null,
        ),
      keepFingerprint: (identity: string, items: readonly number[]) =>
        forgiving(
          Effect.asVoid(
            sql`INSERT OR IGNORE INTO fingerprints ${sql.insert({ identity, items: new Uint8Array(Uint32Array.from(items).buffer) })}`,
          ),
          undefined,
        ),
      all: forgiving(
        Effect.map(sql<Row>`SELECT * FROM reads`, (rows): readonly CachedRead[] => rows.map(fromRow)),
        [],
      ),
      put: (read: CachedRead) =>
        forgiving(Effect.asVoid(sql`INSERT OR REPLACE INTO reads ${sql.insert(toRow(read))}`), undefined),
      remove: (path: string) =>
        forgiving(
          Effect.andThen(
            sql`DELETE FROM reads WHERE path = ${path}`,
            Effect.asVoid(sql`DELETE FROM since WHERE path = ${path}`),
          ),
          undefined,
        ),
    }
  }).pipe(Effect.provide(Reactivity.layer))

export type TrackCache = Effect.Success<ReturnType<typeof openTrackCache>>
