import { describe, expect, test } from "bun:test"

import { applyMenuKey, interpretMenuKey, stepEnabled } from "./menu-nav.ts"

describe("menu keyboard steps", () => {
  const enabled = [false, true, true, false, true]

  test("first and last enabled from the outside", () => {
    expect(stepEnabled(enabled, -1, 1)).toBe(1)
    expect(stepEnabled(enabled, enabled.length, -1)).toBe(4)
  })

  test("skips disabled items", () => {
    expect(stepEnabled(enabled, 2, 1)).toBe(4)
    expect(stepEnabled(enabled, 4, -1)).toBe(2)
  })

  test("holds at the ends instead of wrapping", () => {
    expect(stepEnabled(enabled, 4, 1)).toBe(4)
    expect(stepEnabled(enabled, 1, -1)).toBe(1)
  })

  test("nothing enabled", () => {
    expect(stepEnabled([false, false], -1, 1)).toBe(-1)
  })

  test("arrows, Home, End, Enter, and Escape; Space is not a menu key", () => {
    expect(interpretMenuKey("up")).toEqual({ type: "move", delta: -1 })
    expect(interpretMenuKey("Down")).toEqual({ type: "move", delta: 1 })
    expect(interpretMenuKey("home")).toEqual({ type: "edge", edge: "start" })
    expect(interpretMenuKey("end")).toEqual({ type: "edge", edge: "end" })
    expect(interpretMenuKey("enter")).toEqual({ type: "activate" })
    expect(interpretMenuKey("Escape")).toEqual({ type: "dismiss" })
    expect(interpretMenuKey("space")).toBeNull()
    expect(interpretMenuKey(" ")).toBeNull()
  })

  test("applyMenuKey moves and jumps without wrapping", () => {
    expect(applyMenuKey(enabled, 2, { type: "move", delta: 1 })).toBe(4)
    expect(applyMenuKey(enabled, 2, { type: "move", delta: -1 })).toBe(1)
    expect(applyMenuKey(enabled, 2, { type: "edge", edge: "start" })).toBe(1)
    expect(applyMenuKey(enabled, 2, { type: "edge", edge: "end" })).toBe(4)
  })

  test("ActionMenu and SortMenu wire menu-nav", async () => {
    const menu = await Bun.file(new URL("./components/ui/menu.tsx", import.meta.url)).text()
    const sort = await Bun.file(new URL("./components/ui/sort-menu.tsx", import.meta.url)).text()
    const dispatch = await Bun.file(new URL("./library/app-key-dispatch.ts", import.meta.url)).text()
    expect(menu).toContain("interpretMenuKey")
    expect(menu).toContain("autoFocus")
    expect(menu).toContain("MenuSurface")
    expect(sort).toContain("interpretMenuKey")
    expect(sort).toContain("MenuSurface")
    expect(dispatch).toContain("interpretMenuKey")
  })
})
