import { describe, expect, test } from "@effect/vitest"

import {
  formatDuration,
  formatQualityBadge,
  formatSampleRate,
  formatSampleRateCompact,
  formatSource,
  trackArtistLine,
  trackMetaLine,
  trackTitle,
} from "../track-display.ts"

describe("track display", () => {
  test("formats duration, rate, and source for a scannable row", () => {
    expect(formatDuration(185.4)).toBe("3:05")
    expect(formatDuration(0)).toBe("—")
    expect(formatSampleRate(44100)).toBe("44.1 kHz")
    expect(formatSampleRate(48000)).toBe("48 kHz")
    expect(formatSampleRateCompact(44100)).toBe("44.1kHz")
    expect(formatSource("ytdlp")).toBe("yt-dlp")
    expect(
      trackMetaLine({
        artist: "Dusk",
        format: "wav",
        sampleRate: 44100,
        source: "ytdlp",
        playable: true,
        room: "inbox",
        processed: false,
      }),
    ).toBe("Dusk · wav · 44.1 kHz · yt-dlp")
  })

  test("builds a TIDAL-style quality badge from bits and rate", () => {
    expect(formatQualityBadge({ bitsPerSample: 24, sampleRate: 44100 })).toBe("24-bit 44.1kHz")
    expect(formatQualityBadge({ bitsPerSample: 16, sampleRate: 48000 })).toBe("16-bit 48kHz")
    expect(formatQualityBadge({ bitsPerSample: 0, sampleRate: 44100 })).toBe("44.1kHz")
    expect(formatQualityBadge({ format: "wav" })).toBe("WAV")
    expect(formatQualityBadge({})).toBe("")
  })

  test("prefers title, then filename, and only shows artist when present", () => {
    expect(trackTitle({ title: "Folded", path: "/vault/inbox/x.wav" })).toBe("Folded")
    expect(trackTitle({ title: "  ", path: "/vault/inbox/midnight.wav" })).toBe("midnight.wav")
    expect(trackArtistLine({ artist: "Dusk" })).toBe("Dusk")
    expect(trackArtistLine({ artist: "  " })).toBe("")
  })
})
