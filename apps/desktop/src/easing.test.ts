import { describe, expect, test } from "bun:test"

import { DURATION_MS, clampUnit, cubicBezier, easeInOut, easeOut, interpolate, EASE_OUT } from "./easing.ts"

describe("easing helpers", () => {
  test("clampUnit rejects non-finite and out-of-range values", () => {
    expect(clampUnit(-1)).toBe(0)
    expect(clampUnit(2)).toBe(1)
    expect(clampUnit(Number.NaN)).toBe(0)
    expect(clampUnit(0.25)).toBe(0.25)
  })

  test("cubic-bezier endpoints stay at rest and the target", () => {
    expect(cubicBezier(0, EASE_OUT)).toBe(0)
    expect(cubicBezier(1, EASE_OUT)).toBe(1)
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
  })

  test("ease-out is ahead of linear at the midpoint (fast start)", () => {
    expect(easeOut(0.5)).toBeGreaterThan(0.5)
    expect(easeInOut(0.5)).toBeGreaterThan(0)
    expect(easeInOut(0.5)).toBeLessThan(1)
  })

  test("interpolate uses the ease and stays in range", () => {
    expect(interpolate(10, 20, 0)).toBe(10)
    expect(interpolate(10, 20, 1)).toBe(20)
    expect(interpolate(10, 20, 0.5)).toBeGreaterThan(15)
    expect(DURATION_MS.press).toBeGreaterThanOrEqual(100)
    expect(DURATION_MS.press).toBeLessThanOrEqual(160)
    expect(DURATION_MS.enter).toBeLessThan(200)
  })
})
