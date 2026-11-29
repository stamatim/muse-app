import { Database } from "bun:sqlite"
import { describe, expect, test } from "@effect/vitest"

import { IndexCache, migrateCache, readSchemaVersion, SCHEMA_VERSION } from "../cache.ts"
import type { TrackRecord } from "../types.ts"

/** The tracks table as it shipped before schema versioning (PR 5B). */
const LEGACY_TRACKS = `
CREATE TABLE tracks (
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
`

const track = (overrides: Partial<TrackRecord> & Pick<TrackRecord, "path" | "room">): TrackRecord => ({
  identity: overrides.path,
  format: "wav",
  processed: overrides.room !== "inbox",
  keeper: true,
  playable: true,
  hasCover: false,
  durationSecs: 180,
  sampleRate: 44100,
  channels: 2,
  bitsPerSample: 16,
  codec: "pcm",
  fingerprint: [],
  fields: {},
  mtimeMs: 1,
  size: 100,
  title: "Title",
  artist: "Artist",
  ...overrides,
})

describe("index cache queries", () => {
  test("search and sort run in SQL, not over the full table in memory", () => {
    const cache = IndexCache.memory()
    cache.upsert(track({ path: "/a.wav", room: "inbox", title: "Night Bus", artist: "Dusk", durationSecs: 240 }))
    cache.upsert(
      track({ path: "/b.wav", room: "inbox", title: "Dawn", artist: "Zed", durationSecs: 90, format: "flac" }),
    )
    cache.upsert(
      track({
        path: "/c.wav",
        room: "collection",
        title: "Night Drive",
        artist: "Dusk",
        source: "ytdlp",
      }),
    )

    const night = cache.forView("inbox", { search: "night" })
    expect(night.map((item) => item.path)).toEqual(["/a.wav"])

    const byTime = cache.forView("inbox", { sortBy: "duration", sortDir: "asc" })
    expect(byTime.map((item) => item.path)).toEqual(["/b.wav", "/a.wav"])

    const byFormat = cache.forView("inbox", { sortBy: "format", sortDir: "desc" })
    expect(byFormat[0]!.format).toBe("wav")
    expect(byFormat[1]!.format).toBe("flac")

    const sourced = cache.forView("collection", { search: "ytdlp" })
    expect(sourced).toHaveLength(1)
    expect(cache.countForView("inbox")).toBe(2)
    expect(cache.countForView("collection")).toBe(1)
  })

  test("LIKE metacharacters are treated as literals", () => {
    const cache = IndexCache.memory()
    cache.upsert(track({ path: "/100%.wav", room: "inbox", title: "100%" }))
    cache.upsert(track({ path: "/other.wav", room: "inbox", title: "1000" }))
    expect(cache.forView("inbox", { search: "100%" }).map((item) => item.path)).toEqual(["/100%.wav"])
  })

  test("list queries skip fingerprint JSON until a full-row read", () => {
    const cache = IndexCache.memory()
    cache.upsert(
      track({
        path: "/a.wav",
        room: "inbox",
        fingerprint: [1, 2, 3],
        fields: { bpm: "120" },
        pcmSha256: "abc",
      }),
    )

    const parses: string[] = []
    const original = JSON.parse
    JSON.parse = ((value: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
      parses.push(value)
      return original(value, reviver)
    }) as typeof JSON.parse
    try {
      const listed = cache.forView("inbox")
      expect(listed).toHaveLength(1)
      expect(listed[0]!.title).toBe("Title")
      expect(parses).toEqual([])
      expect(listed[0]!.fingerprint).toEqual([])
      expect(listed[0]!.fields).toEqual({})
      expect(parses).toEqual([])

      const allList = cache.allList()
      expect(allList[0]!.fingerprint).toEqual([])
      expect(parses).toEqual([])

      const full = cache.byPath("/a.wav")
      expect(full?.pcmSha256).toBe("abc")
      expect(parses).toEqual([])
      expect(full?.fingerprint).toEqual([1, 2, 3])
      expect(full?.fields).toEqual({ bpm: "120" })
      expect(parses).toEqual(["[1,2,3]", '{"bpm":"120"}'])
    } finally {
      JSON.parse = original
    }
  })

  test("sorts by BPM and Camelot key in SQL", () => {
    const cache = IndexCache.memory()
    cache.upsert(track({ path: "/slow.wav", room: "inbox", bpm: 90, musicalKey: "10A" }))
    cache.upsert(track({ path: "/mid.wav", room: "inbox", bpm: 128, musicalKey: "8A" }))
    cache.upsert(track({ path: "/fast.wav", room: "inbox", bpm: 174, musicalKey: "8B" }))
    cache.upsert(track({ path: "/none.wav", room: "inbox", bpm: null, musicalKey: null }))

    expect(cache.forView("inbox", { sortBy: "bpm", sortDir: "asc" }).map((item) => item.path)).toEqual([
      "/slow.wav",
      "/mid.wav",
      "/fast.wav",
      "/none.wav",
    ])
    expect(cache.forView("inbox", { sortBy: "key", sortDir: "asc" }).map((item) => item.path)).toEqual([
      "/mid.wav",
      "/fast.wav",
      "/slow.wav",
      "/none.wav",
    ])
  })

  test("playablePaths is an in-memory set, not a per-path lookup", () => {
    const cache = IndexCache.memory()
    cache.upsert(track({ path: "/ok.wav", room: "inbox", playable: true }))
    cache.upsert(track({ path: "/bad.wav", room: "inbox", playable: false }))
    expect([...cache.playablePaths()].sort()).toEqual(["/ok.wav"])
    expect([...cache.paths()].sort()).toEqual(["/bad.wav", "/ok.wav"])
  })
})

describe("sqlite schema version", () => {
  test("a fresh cache is the current schema version", () => {
    const cache = IndexCache.memory()
    expect(cache.schemaVersion).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBe(2)
  })

  test("upgrades an unversioned v1 database without dropping rows", () => {
    const db = new Database(":memory:")
    db.exec(LEGACY_TRACKS)
    db.query(
      `INSERT INTO tracks (
        path, identity, format, room, processed, keeper, playable, unplayable_reason,
        title, artist, album_artist, album, date, track_number, genres, remixer, label,
        has_cover, receipt, source, duration_secs, sample_rate, channels, bits_per_sample,
        codec, fingerprint, pcm_sha256, fields, mtime_ms, size
      ) VALUES (
        '/vault/inbox/night.wav', 'id-1', 'wav', 'inbox', 0, 1, 1, NULL,
        'Night Bus', 'Dusk', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
        0, NULL, NULL, 180, 44100, 2, 16,
        'pcm', '[]', NULL, '{}', 1, 100
      )`,
    ).run()

    const before = db.query("PRAGMA table_info(tracks)").all() as { name: string }[]
    expect(before.map((row) => row.name)).not.toContain("bpm")
    expect(readSchemaVersion(db)).toBe(1)

    const version = migrateCache(db)
    expect(version).toBe(SCHEMA_VERSION)
    expect(readSchemaVersion(db)).toBe(SCHEMA_VERSION)
    migrateCache(db)
    expect(readSchemaVersion(db)).toBe(SCHEMA_VERSION)

    const after = db.query("PRAGMA table_info(tracks)").all() as { name: string }[]
    const names = after.map((row) => row.name)
    expect(names).toContain("bpm")
    expect(names).toContain("musical_key")
    expect(names).toContain("bpm_user_edited")
    expect(names).toContain("key_user_edited")

    const cache = new IndexCache(db)
    const row = cache.byPath("/vault/inbox/night.wav")
    expect(row?.title).toBe("Night Bus")
    expect(row?.artist).toBe("Dusk")
    expect(row?.bpm).toBeNull()
    expect(row?.musicalKey).toBeNull()
    expect(row?.bpmUserEdited).toBe(false)
    expect(cache.schemaVersion).toBe(SCHEMA_VERSION)
  })
})
