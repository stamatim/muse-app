import { describe, expect, test } from "bun:test"

import { color, fill, measure } from "../../theme.ts"
import { MENU_ROW_HEIGHT, MENU_SURFACE_FILL, menuRowStyle } from "./menu.tsx"
import { SORT_KEYS, SORT_MENU_WIDTH } from "./sort-menu.tsx"

describe("shared menu surface", () => {
  test("popover fill is an opaque design-system hex, not card or transparent", () => {
    expect(MENU_SURFACE_FILL).toBe(fill.raised)
    expect(MENU_SURFACE_FILL).toMatch(/^#[0-9a-f]{6}$/)
    expect(MENU_SURFACE_FILL).not.toBe(color.card)
    expect(MENU_SURFACE_FILL).not.toBe("transparent")
    expect(MENU_ROW_HEIGHT).toBe(measure.control)
    expect(SORT_MENU_WIDTH).toBe(measure.menu)
  })

  test("every item uses the same row height and the raised surface", () => {
    const idle = menuRowStyle(false)
    const active = menuRowStyle(true)
    const disabled = menuRowStyle(false, true)
    expect(idle.height).toBe(MENU_ROW_HEIGHT)
    expect(idle.minHeight).toBe(MENU_ROW_HEIGHT)
    expect(idle.maxHeight).toBe(MENU_ROW_HEIGHT)
    expect(idle.flexShrink).toBe(0)
    expect(idle.backgroundColor).toBe(fill.raised)
    expect(active.backgroundColor).toBe(fill.raisedHover)
    expect(disabled.opacity).toBeLessThan(1)
    expect(SORT_KEYS).toHaveLength(9)
  })

  test("ActionMenu and SortMenu paint on a deferred occluding layer", async () => {
    const menu = await Bun.file(new URL("./menu.tsx", import.meta.url)).text()
    const sort = await Bun.file(new URL("./sort-menu.tsx", import.meta.url)).text()
    expect(menu).toContain("<anchored")
    expect(menu).toContain("deferred")
    expect(menu).toContain("occlude")
    expect(menu).toContain("capturePointer")
    expect(menu).toContain("MenuSeparator")
    expect(menu).toContain("overflowY: \"scroll\"")
    expect(menu).toContain("minHeight: 0")
    expect(sort).toContain("MenuSurface")
    expect(sort).toContain("MenuSeparator")
    expect(sort).toContain("menuRowStyle")
  })
})
