import { describe, expect, test } from "bun:test"
import type { TrackRecord } from "@muse/domain"

import { trackAt, tracksByPath } from "./track-index.ts"

const track = (path: string, title: string): TrackRecord => ({
  identity: path,
  path,
  format: "wav",
  room: "inbox",
  processed: false,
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
  title,
  artist: "Artist",
})

describe("tracksByPath", () => {
  test("looks up the current track and queued paths without a linear scan", () => {
    const tracks = [track("/a.wav", "A"), track("/b.wav", "B"), track("/c.wav", "C")]
    const byPath = tracksByPath(tracks)
    expect(byPath.size).toBe(3)
    expect(trackAt(byPath, "/b.wav")?.title).toBe("B")
    expect(trackAt(byPath, "/missing.wav")).toBeNull()
    expect(trackAt(byPath, null)).toBeNull()
    expect(["/c.wav", "/a.wav"].map((path) => trackAt(byPath, path)?.title)).toEqual(["C", "A"])
  })
})
