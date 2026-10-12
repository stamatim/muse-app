import { describe, expect, test } from "bun:test"

import { measure } from "./theme.ts"
import {
  SEEK_THROTTLE_MS,
  asPaintedBox,
  beginDrag,
  displayRatio,
  endDrag,
  fallbackTrackBounds,
  ignorePlaybackTick,
  moveDrag,
  parsePaintedBounds,
  ratioFromPointer,
  tooltipLeft,
} from "./scrubber.ts"

describe("seek pointer math", () => {
  test("maps window x against painted bounds, not chrome guesses", () => {
    const bounds = { left: 400, width: 200 }
    expect(ratioFromPointer(400, bounds)).toBe(0)
    expect(ratioFromPointer(500, bounds)).toBe(0.5)
    expect(ratioFromPointer(600, bounds)).toBe(1)
    expect(ratioFromPointer(0, bounds)).toBe(0)
    expect(ratioFromPointer(900, bounds)).toBe(1)
    expect(parsePaintedBounds([400, 10, 200, 44])).toEqual({ left: 400, width: 200 })
    expect(parsePaintedBounds({ x: 400, y: 10, width: 200, height: 44 })).toEqual({ left: 400, width: 200 })
    expect(asPaintedBox({ x: 400, y: 10, width: 200, height: 44 })?.height).toBe(44)
    expect(asPaintedBox([400, 10, 200, 44])?.height).toBe(44)
    expect(parsePaintedBounds([0, 0, 4, 10])).toBeNull()
    expect(parsePaintedBounds(null)).toBeNull()
  })

  test("sidebar shifts a fallback box; inspector above the player does not", () => {
    const chrome = { windowWidth: 1280, leftChrome: 80, rightChrome: 80, sidebarWidth: measure.sidebar, inspectorWidth: measure.inspector }
    const withSidebar = fallbackTrackBounds({ ...chrome, sidebar: true, inspector: false })
    const sidebarHidden = fallbackTrackBounds({ ...chrome, sidebar: false, inspector: false })
    const inspectorOpen = fallbackTrackBounds({ ...chrome, sidebar: true, inspector: true })
    expect(withSidebar.left - sidebarHidden.left).toBe(measure.sidebar)
    expect(inspectorOpen).toEqual(withSidebar)
    expect(ratioFromPointer(withSidebar.left + withSidebar.width / 2, withSidebar)).toBe(0.5)
    expect(ratioFromPointer(sidebarHidden.left + sidebarHidden.width / 2, sidebarHidden)).toBe(0.5)
  })

  test("tooltip stays inside the track", () => {
    expect(tooltipLeft(0, 200, 52)).toBe(0)
    expect(tooltipLeft(1, 200, 52)).toBe(148)
    expect(tooltipLeft(0.5, 200, 52)).toBe(74)
  })
})

describe("seek drag state machine", () => {
  test("press seeks immediately; moves throttle; release always commits", () => {
    const start = beginDrag(0.25, 1000)
    expect(start.phase).toBe("dragging")
    expect(ignorePlaybackTick(start.phase)).toBe(true)
    expect(displayRatio(start.ratio, 0.1, 0.8)).toBe(0.25)

    const early = moveDrag(start, 0.4, 1020)
    expect(early.seek).toBe(false)
    expect(early.state.ratio).toBe(0.4)
    expect(displayRatio(early.state.ratio, null, 0.9)).toBe(0.4)

    const later = moveDrag(early.state, 0.7, 1000 + SEEK_THROTTLE_MS)
    expect(later.seek).toBe(true)
    expect(later.state.lastSeekAt).toBe(1000 + SEEK_THROTTLE_MS)

    const done = endDrag(later.state)
    expect(done.seek).toBe(true)
    expect(done.ratio).toBe(0.7)
    expect(ignorePlaybackTick("idle")).toBe(false)
  })
})
