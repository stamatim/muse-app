import { describe, expect, test } from "bun:test"

import { loadingHighlight, loadingSequence, visHeights, visMode, VIS_BARS } from "./bar-visualizer.ts"

describe("bar visualizer", () => {
  test("maps player state onto idle / pulse / wave / loading", () => {
    expect(visMode({ loaded: false, playing: false })).toBe("idle")
    expect(visMode({ loaded: true, playing: false })).toBe("pulse")
    expect(visMode({ loaded: true, playing: true })).toBe("wave")
    expect(visMode({ loaded: true, playing: true, buffering: true })).toBe("loading")
  })

  test("loading sequence walks pairs from the outside in", () => {
    expect(loadingSequence(5)[0]).toEqual([0, 4])
    expect(loadingSequence(5)[2]).toEqual([2, 2])
    expect(loadingSequence(0)).toEqual([])
    expect(loadingHighlight(4, 0)).toEqual([0, 3])
    expect(loadingHighlight(4, 90)).toEqual([1, 2])
  })

  test("wave downsamples the live spectrum; silence stays a calm pulse", () => {
    const loud = visHeights(Array.from({ length: 32 }, (_, i) => (i < 8 ? 0.9 : 0.1)), "wave", 0)
    expect(loud).toHaveLength(VIS_BARS)
    expect(Math.max(...loud)).toBeGreaterThan(0.5)
    const quiet = visHeights(Array.from({ length: 32 }, () => 0), "wave", 0)
    expect(quiet.every((value) => value > 0 && value < 0.5)).toBe(true)
    expect(visHeights([], "idle", 0).every((value) => value === 0.16)).toBe(true)
    expect(visHeights([], "loading", 0).some((value) => value > 0.5)).toBe(true)
  })
})
