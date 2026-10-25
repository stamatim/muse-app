import { describe, expect, test } from "bun:test"

import { IndexCache } from "./cache.ts"
import type { TrackRecord } from "./types.ts"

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
    cache.upsert(track({ path: "/b.wav", room: "inbox", title: "Dawn", artist: "Zed", durationSecs: 90, format: "flac" }))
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

  test("playablePaths is an in-memory set, not a per-path lookup", () => {
    const cache = IndexCache.memory()
    cache.upsert(track({ path: "/ok.wav", room: "inbox", playable: true }))
    cache.upsert(track({ path: "/bad.wav", room: "inbox", playable: false }))
    expect([...cache.playablePaths()].sort()).toEqual(["/ok.wav"])
    expect([...cache.paths()].sort()).toEqual(["/bad.wav", "/ok.wav"])
  })
})
