import { describe, expect, test } from "bun:test"

import { measure, radius } from "../../theme.ts"
import { MENU_ROW_HEIGHT } from "./menu.tsx"
import { SORT_CHECK_SLOT, SORT_KEYS, SORT_MENU_WIDTH } from "./sort-menu.tsx"

describe("sort menu", () => {
  test("Apple Music-style menu: one trigger, reserved check slot, key + direction", () => {
    expect(measure.controlSm).toBe(32)
    expect(SORT_CHECK_SLOT).toBe(16)
    expect(SORT_MENU_WIDTH).toBe(220)
    expect(radius.md).toBe(8)
    expect(SORT_KEYS.map((entry) => entry.label)).toEqual([
      "Title",
      "Artist",
      "Album",
      "Time",
      "BPM",
      "Key",
      "Format",
      "Rate",
      "Source",
    ])
    expect(MENU_ROW_HEIGHT).toBe(40)
  })
})
