import { describe, expect, test } from "bun:test"

import { audioMime, clock, seekTo } from "./preview-time.ts"

describe("audioMime", () => {
  test("names the formats Muse reads, whatever the case", () => {
    expect(audioMime("Inbox/WIP/a.wav")).toBe("audio/wav")
    expect(audioMime("Inbox/Beatport/a.AIFF")).toBe("audio/aiff")
    expect(audioMime("Inbox/Beatport/a.aif")).toBe("audio/aiff")
    expect(audioMime("Inbox/Downtify/a.mp3")).toBe("audio/mpeg")
    expect(audioMime("Library/a.m4a")).toBe("audio/mp4")
    expect(audioMime("Library/a.flac")).toBe("audio/flac")
  })

  test("leaves an unknown one to the webview", () => {
    expect(audioMime("Library/a.xyz")).toBe("")
    expect(audioMime("Library/noext")).toBe("")
  })
})

describe("seekTo", () => {
  test("moves by the step, and stays inside the track", () => {
    expect(seekTo(10, 5, 60)).toBe(15)
    expect(seekTo(2, -5, 60)).toBe(0)
    expect(seekTo(58, 5, 60)).toBe(60)
  })

  test("goes nowhere before the length is known", () => {
    expect(seekTo(0, 5, Number.NaN)).toBe(0)
    expect(seekTo(0, 5, Number.POSITIVE_INFINITY)).toBe(0)
  })
})

describe("clock", () => {
  test("minutes and seconds, rounded down", () => {
    expect(clock(0)).toBe("0:00")
    expect(clock(65.9)).toBe("1:05")
    expect(clock(3600)).toBe("60:00")
  })

  test("an unknown length is a dash", () => {
    expect(clock(Number.NaN)).toBe("–:––")
  })
})
