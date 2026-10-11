import { describe, expect, test } from "bun:test"

import { formatDuration, formatSampleRate, formatSource, trackMetaLine } from "./track-display.ts"

describe("track display", () => {
  test("formats duration, rate, and source for a scannable row", () => {
    expect(formatDuration(185.4)).toBe("3:05")
    expect(formatDuration(0)).toBe("—")
    expect(formatSampleRate(44100)).toBe("44.1 kHz")
    expect(formatSampleRate(48000)).toBe("48 kHz")
    expect(formatSource("ytdlp")).toBe("yt-dlp")
    expect(trackMetaLine({
      artist: "Dusk",
      format: "wav",
      sampleRate: 44100,
      source: "ytdlp",
      playable: true,
      room: "inbox",
      processed: false,
    })).toBe("Dusk · wav · 44.1 kHz · yt-dlp")
  })
})
