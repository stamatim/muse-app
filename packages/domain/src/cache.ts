import { Database } from "bun:sqlite"

import type { Room, TrackRecord } from "./types.ts"

const SCHEMA = `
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
`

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
  has_cover: number
  receipt: string | null
  source: string | null
  duration_secs: number
  sample_rate: number
  channels: number
  bits_per_sample: number
  codec: string
  fingerprint: string
  pcm_sha256: string | null
  fields: string
  mtime_ms: number
  size: number
}

const toRecord = (row: TrackRow): TrackRecord => ({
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
  receipt: row.receipt,
  source: row.source,
  durationSecs: row.duration_secs,
  sampleRate: row.sample_rate,
  channels: row.channels,
  bitsPerSample: row.bits_per_sample,
  codec: row.codec,
  fingerprint: JSON.parse(row.fingerprint) as number[],
  pcmSha256: row.pcm_sha256,
  fields: JSON.parse(row.fields) as Record<string, string>,
  mtimeMs: row.mtime_ms,
  size: row.size,
})

export class IndexCache {
  constructor(private readonly db: Database) {
    this.db.exec(SCHEMA)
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

  upsert(track: TrackRecord): void {
    this.db.query(
      `INSERT OR REPLACE INTO tracks (
        path, identity, format, room, processed, keeper, playable, unplayable_reason,
        title, artist, album_artist, album, date, track_number, genres, remixer, label,
        has_cover, receipt, source, duration_secs, sample_rate, channels, bits_per_sample,
        codec, fingerprint, pcm_sha256, fields, mtime_ms, size
      ) VALUES (
        $path, $identity, $format, $room, $processed, $keeper, $playable, $unplayable_reason,
        $title, $artist, $album_artist, $album, $date, $track_number, $genres, $remixer, $label,
        $has_cover, $receipt, $source, $duration_secs, $sample_rate, $channels, $bits_per_sample,
        $codec, $fingerprint, $pcm_sha256, $fields, $mtime_ms, $size
      )`,
    ).run({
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
    const row = this.db
      .query("SELECT * FROM tracks WHERE path = $path")
      .get({ $path: path }) as TrackRow | null
    return row ? toRecord(row) : undefined
  }

  byIdentity(identity: string): TrackRecord[] {
    const rows = this.db
      .query("SELECT * FROM tracks WHERE identity = $identity")
      .all({ $identity: identity }) as TrackRow[]
    return rows.map(toRecord)
  }

  all(): TrackRecord[] {
    return (this.db.query("SELECT * FROM tracks ORDER BY artist, title, path").all() as TrackRow[]).map(
      toRecord,
    )
  }

  forView(view: Room): TrackRecord[] {
    const tracks = this.all()
    if (view === "collection") {
      return tracks.filter((track) => track.room === "collection" || track.room === "dj")
    }
    return tracks.filter((track) => track.room === view)
  }
}
