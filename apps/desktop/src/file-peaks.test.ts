import { describe, expect, test } from "bun:test"

import {
  FILE_PEAK_BARS,
  barPlayed,
  downsampleFilePeaks,
  hasUsablePeaks,
  peaksForPath,
  waveformPaintMode,
} from "./file-peaks.ts"

describe("file peaks mapping", () => {
  test("downsamples by taking the max of each bucket", () => {
    expect(downsampleFilePeaks([0.1, 0.8, 0.2, 0.4], 2)).toEqual([0.8, 0.4])
    expect(downsampleFilePeaks([0.5, 0.25], 2)).toEqual([0.5, 0.25])
    expect(downsampleFilePeaks([], 4)).toEqual([0, 0, 0, 0])
    expect(downsampleFilePeaks([0.5], 4)).toEqual([0.5, 0.5, 0.5, 0.5])
    expect(downsampleFilePeaks([0.2, 0.4], 0)).toEqual([])
    expect(downsampleFilePeaks(Array.from({ length: 256 }, (_, i) => (i % 2 ? 0.9 : 0.1)), FILE_PEAK_BARS)).toHaveLength(
      FILE_PEAK_BARS,
    )
  })

  test("falls back to the solid bar while peaks load, miss, or fail", () => {
    expect(waveformPaintMode(undefined, "/a", undefined)).toBe("solid")
    expect(waveformPaintMode(null, "/a", "/a")).toBe("solid")
    expect(waveformPaintMode([], "/a", "/a")).toBe("solid")
    expect(waveformPaintMode([0, 0, 0], "/a", "/a")).toBe("solid")
    expect(waveformPaintMode([0.4, 0.2], "/a", "/b")).toBe("solid")
    expect(waveformPaintMode([0.4, 0.2], "/a", "/a")).toBe("peaks")
    expect(hasUsablePeaks(undefined)).toBe(false)
    expect(hasUsablePeaks([0, 0])).toBe(false)
    expect(hasUsablePeaks([0, 0.2])).toBe(true)
    expect(peaksForPath("/a", "/a", [0.3])).toEqual([0.3])
    expect(peaksForPath("/a", "/b", [0.3])).toBeNull()
  })

  test("played bars sit at or before the playhead", () => {
    expect(barPlayed(0, 4, 0)).toBe(false)
    expect(barPlayed(0, 4, 0.25)).toBe(true)
    expect(barPlayed(1, 4, 0.25)).toBe(false)
    expect(barPlayed(1, 4, 0.5)).toBe(true)
    expect(barPlayed(3, 4, 1)).toBe(true)
    expect(barPlayed(0, 0, 0.5)).toBe(false)
  })
})
