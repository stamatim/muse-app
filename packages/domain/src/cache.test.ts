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
})
