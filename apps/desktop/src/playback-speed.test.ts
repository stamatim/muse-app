import { describe, expect, test } from "bun:test"

import { SPEED_STEPS, clampSpeed, cycleSpeed, formatSpeed } from "./playback-speed.ts"

describe("playback speed", () => {
  test("clamps and snaps onto 0.5×–2× steps", () => {
    expect(clampSpeed(undefined)).toBe(1)
    expect(clampSpeed(1.2)).toBe(1.25)
    expect(clampSpeed(0.1)).toBe(0.5)
    expect(clampSpeed(9)).toBe(2)
    expect(SPEED_STEPS[0]).toBe(0.5)
    expect(SPEED_STEPS.at(-1)).toBe(2)
  })

  test("cycles through the steps and wraps", () => {
    expect(cycleSpeed(1)).toBe(1.25)
    expect(cycleSpeed(2)).toBe(0.5)
    expect(cycleSpeed(1, -1)).toBe(0.75)
    expect(cycleSpeed(0.5, -1)).toBe(2)
  })

  test("labels use the multiplication sign", () => {
    expect(formatSpeed(1)).toBe("1×")
    expect(formatSpeed(1.25)).toBe("1.25×")
    expect(formatSpeed(0.5)).toBe("0.5×")
  })
})
