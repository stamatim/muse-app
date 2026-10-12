import { describe, expect, test } from "bun:test"

import { SHIMMER_MAX, SHIMMER_MIN, shimmerOpacity } from "./shimmer.ts"

describe("shimmer opacity", () => {
  test("oscillates between the muted and full text opacities", () => {
    const a = shimmerOpacity(0)
    const b = shimmerOpacity(400)
    const c = shimmerOpacity(800)
    expect(a).toBeGreaterThanOrEqual(SHIMMER_MIN)
    expect(a).toBeLessThanOrEqual(SHIMMER_MAX)
    expect(b).not.toBe(a)
    expect(c).toBeGreaterThanOrEqual(SHIMMER_MIN)
    expect(shimmerOpacity(1600)).toBeCloseTo(a, 5)
    expect(shimmerOpacity(-20)).toBe(a)
  })
})
