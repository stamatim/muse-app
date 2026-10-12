import { describe, expect, test } from "bun:test"

import { measure } from "./theme.ts"
import {
  applyResize,
  clampPane,
  INSPECTOR_MAX,
  INSPECTOR_MIN,
  resolveInspectorWidth,
  resolveSidebarWidth,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
} from "./pane-resize.ts"

describe("pane resize clamps", () => {
  test("clamps to the inclusive bounds and ignores non-finite input", () => {
    expect(clampPane(200, 180, 360)).toBe(200)
    expect(clampPane(100, 180, 360)).toBe(180)
    expect(clampPane(999, 180, 360)).toBe(360)
    expect(clampPane(Number.NaN, 180, 360)).toBe(180)
    expect(SIDEBAR_MIN).toBe(180)
    expect(SIDEBAR_MAX).toBe(360)
    expect(INSPECTOR_MIN).toBe(260)
    expect(INSPECTOR_MAX).toBe(480)
  })

  test("applies a drag delta, inverted for the inspector handle", () => {
    expect(applyResize(232, 40, SIDEBAR_MIN, SIDEBAR_MAX)).toBe(272)
    expect(applyResize(232, -80, SIDEBAR_MIN, SIDEBAR_MAX)).toBe(180)
    expect(applyResize(320, 40, INSPECTOR_MIN, INSPECTOR_MAX, true)).toBe(280)
    expect(applyResize(320, -200, INSPECTOR_MIN, INSPECTOR_MAX, true)).toBe(480)
  })

  test("falls back to the measure token when nothing is stored", () => {
    expect(resolveSidebarWidth(undefined)).toBe(measure.sidebar)
    expect(resolveSidebarWidth(null)).toBe(measure.sidebar)
    expect(resolveSidebarWidth(120)).toBe(SIDEBAR_MIN)
    expect(resolveInspectorWidth(undefined)).toBe(measure.inspector)
    expect(resolveInspectorWidth(900)).toBe(INSPECTOR_MAX)
  })
})
