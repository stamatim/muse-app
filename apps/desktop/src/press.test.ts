import { describe, expect, test } from "bun:test"

import { idlePress, isPressed, pressCancel, pressDown, pressUp } from "./press.ts"
import { innerSize, overlayEnter, prefersReducedMotion, pressInset, pressOpacity, PRESS_INSET } from "./press-paint.ts"
import { motion } from "./theme.ts"

describe("press state machine", () => {
  test("pointer down presses; up and leave release", () => {
    const start = idlePress()
    expect(isPressed(start)).toBe(false)
    const down = pressDown(start)
    expect(isPressed(down)).toBe(true)
    expect(pressDown(down)).toBe(down)
    expect(isPressed(pressUp())).toBe(false)
    expect(isPressed(pressCancel())).toBe(false)
  })

  test("disabled never enters pressed", () => {
    expect(isPressed(pressDown(idlePress(), true))).toBe(false)
    expect(isPressed(pressDown({ phase: "pressed" }, true))).toBe(false)
  })
})

describe("press paint and overlay enter", () => {
  test("opacity and inset skip disabled and reduced motion", () => {
    expect(pressOpacity(true, true)).toBe(motion.disabledOpacity)
    expect(pressOpacity(true, false)).toBe(motion.activeOpacity)
    expect(pressOpacity(false, false, true)).toBe(motion.hoverOpacity)
    expect(pressOpacity(false, false)).toBe(1)
    expect(pressInset(true, false, false)).toBe(PRESS_INSET)
    expect(pressInset(true, false, true)).toBe(0)
    expect(pressInset(true, true, false)).toBe(0)
    expect(innerSize(40, 1)).toBe(38)
    expect(innerSize(2, 4)).toBe(0)
  })

  test("reduced motion is opt-in via env and drops enter fade", () => {
    expect(prefersReducedMotion({}, false)).toBe(false)
    expect(prefersReducedMotion({ MUSE_REDUCED_MOTION: "1" }, false)).toBe(true)
    expect(prefersReducedMotion({ MUSE_REDUCE_MOTION: "true" }, false)).toBe(true)
    // The macOS Reduce motion setting turns it on without the env var.
    expect(prefersReducedMotion({}, true)).toBe(true)
    const live = overlayEnter(false)
    expect(live.initial).toEqual({ opacity: 0 })
    expect(live.animate.opacity).toBe(1)
    expect(live.transition.duration).toBeGreaterThan(0.1)
    const quiet = overlayEnter(true)
    expect(quiet.initial).toBe(false)
    expect(quiet.transition.duration).toBe(0.01)
  })
})
