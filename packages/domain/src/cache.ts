import { Database } from "bun:sqlite"

import type { Room, TrackQuery, TrackRecord, TrackSort } from "./types.ts"

/** Unversioned vaults created before this table are treated as version 1. */
export const SCHEMA_VERSION = 2

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS tracks (
  path TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  format TEXT NOT NULL,
  room TEXT NOT NULL,
  processed INTEGER NOT NULL,
  keeper INTEGER NOT NULL,
  playable INTEGER NOT NULL,
  unplayable_reason TEXT,
  title TEXT,
  artist TEXT,
  album_artist TEXT,
  album TEXT,
  date TEXT,
  track_number TEXT,
  genres TEXT,
  remixer TEXT,
  label TEXT,
  has_cover INTEGER NOT NULL,
  receipt TEXT,
  source TEXT,
  duration_secs REAL NOT NULL,
  sample_rate INTEGER NOT NULL,
  channels INTEGER NOT NULL,
  bits_per_sample INTEGER NOT NULL,
  codec TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  pcm_sha256 TEXT,
  fields TEXT NOT NULL,
  mtime_ms REAL NOT NULL,
  size INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tracks_identity ON tracks(identity);
CREATE INDEX IF NOT EXISTS tracks_room ON tracks(room);
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

const COLUMN_MIGRATIONS: Record<number, { table: string; name: string; decl: string }[]> = {
  2: [
    { table: "tracks", name: "bpm", decl: "REAL" },
    { table: "tracks", name: "musical_key", decl: "TEXT" },
    { table: "tracks", name: "bpm_user_edited", decl: "INTEGER NOT NULL DEFAULT 0" },
    { table: "tracks", name: "key_user_edited", decl: "INTEGER NOT NULL DEFAULT 0" },
  ],
}

type TableInfoRow = { name: string }

const tableExists = (db: Database, table: string): boolean => {
  const row = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = $name").get({
    $name: table,
  }) as { name: string } | null
  return Boolean(row)
}

const columnNames = (db: Database, table: string): Set<string> => {
  const rows = db.query(`PRAGMA table_info(${table})`).all() as TableInfoRow[]
  return new Set(rows.map((row) => row.name))
}

const addColumnIfMissing = (db: Database, table: string, name: string, decl: string): void => {
  if (!tableExists(db, table)) return
  if (columnNames(db, table).has(name)) return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`)
}

export const readSchemaVersion = (db: Database): number => {
  if (!tableExists(db, "schema_meta")) return tableExists(db, "tracks") ? 1 : 0
  const row = db.query("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string } | null
  const parsed = row ? Number.parseInt(row.value, 10) : Number.NaN
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return tableExists(db, "tracks") ? 1 : 0
}

const writeSchemaVersion = (db: Database, version: number): void => {
  db.query("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', $value)").run({
    $value: String(version),
  })
}

/** Idempotent: v1 CREATE is IF NOT EXISTS; later versions only ADD missing columns. */
export const migrateCache = (db: Database): number => {
  db.exec(SCHEMA_V1)
  for (let next = 2; next <= SCHEMA_VERSION; next++) {
    for (const column of COLUMN_MIGRATIONS[next] ?? []) {
      addColumnIfMissing(db, column.table, column.name, column.decl)
    }
  }
  writeSchemaVersion(db, SCHEMA_VERSION)
  return SCHEMA_VERSION
}

type TrackRow = {
  path: string
  identity: string
  format: string
  room: Room
  processed: number
  keeper: number
  playable: number
  unplayable_reason: string | null
  title: string | null
  artist: string | null
  album_artist: string | null
  album: string | null
  date: string | null
  track_number: string | null
  genres: string | null
  remixer: string | null
  label: string | null
  bpm?: number | null
  musical_key?: string | null
  bpm_user_edited?: number | null
  key_user_edited?: number | null
  has_cover: number
  receipt: string | null
  source: string | null
  duration_secs: number
  sample_rate: number
  channels: number
  bits_per_sample: number
  codec: string
  fingerprint?: string | null
  pcm_sha256?: string | null
  fields?: string | null
  mtime_ms: number
  size: number
}

/** List/player columns. Fingerprint JSON and custom fields stay off this path. */
export const LIST_COLUMNS = [
  "path",
  "identity",
  "format",
  "room",
  "processed",
  "keeper",
  "playable",
  "unplayable_reason",
  "title",
  "artist",
  "album_artist",
  "album",
  "date",
  "track_number",
  "genres",
  "remixer",
  "label",
  "bpm",
  "musical_key",
  "bpm_user_edited",
  "key_user_edited",
  "has_cover",
  "receipt",
  "source",
  "duration_secs",
  "sample_rate",
  "channels",
  "bits_per_sample",
  "codec",
  "mtime_ms",
  "size",
].join(", ")

const lazyJson = <T>(raw: string | null | undefined, fallback: T): (() => T) => {
  let parsed: T | undefined
  return () => {
    if (parsed !== undefined) return parsed
    if (raw == null || raw === "") {
      parsed = fallback
      return parsed
    }
    parsed = JSON.parse(raw) as T
    return parsed
  }
}

const toRecord = (row: TrackRow): TrackRecord => {
  const fingerprintOf = lazyJson<number[]>(row.fingerprint, [])
  const fieldsOf = lazyJson<Record<string, string>>(row.fields, {})
  return {
    identity: row.identity,
    path: row.path,
    format: row.format,
    room: row.room,
    processed: Boolean(row.processed),
    keeper: Boolean(row.keeper),
    playable: Boolean(row.playable),
    unplayableReason: row.unplayable_reason,
    title: row.title,
    artist: row.artist,
    albumArtist: row.album_artist,
    album: row.album,
    date: row.date,
    trackNumber: row.track_number,
    genres: row.genres,
    remixer: row.remixer,
    label: row.label,
    hasCover: Boolean(row.has_cover),
    bpm: row.bpm ?? null,
    musicalKey: row.musical_key ?? null,
    bpmUserEdited: Boolean(row.bpm_user_edited),
    keyUserEdited: Boolean(row.key_user_edited),
    receipt: row.receipt,
    source: row.source,
    durationSecs: row.duration_secs,
    sampleRate: row.sample_rate,
    channels: row.channels,
    bitsPerSample: row.bits_per_sample,
    codec: row.codec,
    get fingerprint() {
      return fingerprintOf()
    },
    pcmSha256: row.pcm_sha256 ?? null,
    get fields() {
      return fieldsOf()
    },
    mtimeMs: row.mtime_ms,
    size: row.size,
  }
}

export class IndexCache {
  readonly schemaVersion: number

  constructor(private readonly db: Database) {
    this.schemaVersion = migrateCache(this.db)
  }

  static open(path: string): IndexCache {
    return new IndexCache(new Database(path))
  }

  static memory(): IndexCache {
    return new IndexCache(new Database(":memory:"))
  }

  clear(): void {
    this.db.exec("DELETE FROM tracks")
  }

  /** Atomic swap: the live index is replaced only after every row is written. */
  replaceAll(tracks: readonly TrackRecord[]): void {
    const write = this.db.transaction(() => {
      this.db.exec("DELETE FROM tracks")
      for (const track of tracks) this.upsert(track)
    })
    write()
  }

  upsert(track: TrackRecord): void {
    this.db
      .query(
        `INSERT OR REPLACE INTO tracks (
        path, identity, format, room, processed, keeper, playable, unplayable_reason,
        title, artist, album_artist, album, date, track_number, genres, remixer, label,
        bpm, musical_key, bpm_user_edited, key_user_edited,
        has_cover, receipt, source, duration_secs, sample_rate, channels, bits_per_sample,
        codec, fingerprint, pcm_sha256, fields, mtime_ms, size
      ) VALUES (
        $path, $identity, $format, $room, $processed, $keeper, $playable, $unplayable_reason,
        $title, $artist, $album_artist, $album, $date, $track_number, $genres, $remixer, $label,
        $bpm, $musical_key, $bpm_user_edited, $key_user_edited,
        $has_cover, $receipt, $source, $duration_secs, $sample_rate, $channels, $bits_per_sample,
        $codec, $fingerprint, $pcm_sha256, $fields, $mtime_ms, $size
      )`,
      )
      .run({
        $path: track.path,
        $identity: track.identity,
        $format: track.format,
        $room: track.room,
        $processed: track.processed ? 1 : 0,
        $keeper: track.keeper ? 1 : 0,
        $playable: track.playable ? 1 : 0,
        $unplayable_reason: track.unplayableReason ?? null,
        $title: track.title ?? null,
        $artist: track.artist ?? null,
        $album_artist: track.albumArtist ?? null,
        $album: track.album ?? null,
        $date: track.date ?? null,
        $track_number: track.trackNumber ?? null,
        $genres: track.genres ?? null,
        $remixer: track.remixer ?? null,
        $label: track.label ?? null,
        $bpm: track.bpm ?? null,
        $musical_key: track.musicalKey ?? null,
        $bpm_user_edited: track.bpmUserEdited ? 1 : 0,
        $key_user_edited: track.keyUserEdited ? 1 : 0,
        $has_cover: track.hasCover ? 1 : 0,
        $receipt: track.receipt ?? null,
        $source: track.source ?? null,
        $duration_secs: track.durationSecs,
        $sample_rate: track.sampleRate,
        $channels: track.channels,
        $bits_per_sample: track.bitsPerSample,
        $codec: track.codec,
        $fingerprint: JSON.stringify(track.fingerprint),
        $pcm_sha256: track.pcmSha256 ?? null,
        $fields: JSON.stringify(track.fields ?? {}),
        $mtime_ms: track.mtimeMs,
        $size: track.size,
      })
  }

  removePath(path: string): void {
    this.db.query("DELETE FROM tracks WHERE path = $path").run({ $path: path })
  }

  byPath(path: string): TrackRecord | undefined {
    const row = this.db.query("SELECT * FROM tracks WHERE path = $path").get({ $path: path }) as TrackRow | null
    return row ? toRecord(row) : undefined
  }

  byIdentity(identity: string): TrackRecord[] {
    const rows = this.db
      .query("SELECT * FROM tracks WHERE identity = $identity")
      .all({ $identity: identity }) as TrackRow[]
    return rows.map(toRecord)
  }

  all(): TrackRecord[] {
    return (this.db.query("SELECT * FROM tracks ORDER BY artist, title, path").all() as TrackRow[]).map(toRecord)
  }

  /** List-shaped rows: same sort as `all()`, without fingerprint/fields JSON. */
  allList(): TrackRecord[] {
    return (this.db.query(`SELECT ${LIST_COLUMNS} FROM tracks ORDER BY artist, title, path`).all() as TrackRow[]).map(
      toRecord,
    )
  }

  paths(): Set<string> {
    const rows = this.db.query("SELECT path FROM tracks").all() as { path: string }[]
    return new Set(rows.map((row) => row.path))
  }

  playablePaths(): Set<string> {
    const rows = this.db.query("SELECT path FROM tracks WHERE playable = 1").all() as { path: string }[]
    return new Set(rows.map((row) => row.path))
  }

  countForView(view: Room): number {
    const row = this.db.query(`SELECT COUNT(*) AS n FROM tracks WHERE ${roomClause(view)}`).get({
      $room: view,
    }) as { n: number }
    return row.n
  }

  forView(view: Room, query: TrackQuery = {}): TrackRecord[] {
    const sortBy = query.sortBy && SORT_SQL[query.sortBy] ? query.sortBy : "artist"
    const dir = query.sortDir === "desc" ? "DESC" : "ASC"
    const needle = query.search?.trim()
    const searchSql = needle
      ? `AND (
          IFNULL(title, '') LIKE $q ESCAPE '\\' OR
          IFNULL(artist, '') LIKE $q ESCAPE '\\' OR
          IFNULL(album, '') LIKE $q ESCAPE '\\' OR
          IFNULL(source, '') LIKE $q ESCAPE '\\' OR
          path LIKE $q ESCAPE '\\'
        )`
      : ""
    const sql = `SELECT ${LIST_COLUMNS} FROM tracks WHERE ${roomClause(view)} ${searchSql} ORDER BY ${SORT_SQL[sortBy]} ${dir}, title COLLATE NOCASE ASC, path ASC`
    const params: Record<string, string> = { $room: view }
    if (needle) params.$q = likeNeedle(needle)
    return (this.db.query(sql).all(params) as TrackRow[]).map(toRecord)
  }
}

const SORT_SQL: Record<TrackSort, string> = {
  artist: "artist COLLATE NOCASE",
  title: "title COLLATE NOCASE",
  album: "album COLLATE NOCASE",
  duration: "duration_secs",
  bpm: "CASE WHEN bpm IS NULL THEN 1 ELSE 0 END, bpm",
  key: `CASE WHEN musical_key IS NULL OR musical_key = '' THEN 1 ELSE 0 END,
        CAST(substr(musical_key, 1, length(musical_key) - 1) AS INTEGER),
        substr(musical_key, -1)`,
  format: "format COLLATE NOCASE",
  sampleRate: "sample_rate",
  source: "source COLLATE NOCASE",
  path: "path COLLATE NOCASE",
}

const roomClause = (view: Room): string => (view === "collection" ? "room IN ('collection', 'dj')" : "room = $room")

const likeNeedle = (value: string): string => `%${value.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
