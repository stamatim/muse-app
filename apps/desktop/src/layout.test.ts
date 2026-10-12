import { describe, expect, test } from "bun:test"

import {
  ALIGN,
  GAP,
  JUSTIFY,
  SCREEN,
  containerStyle,
  groupGap,
  resolveAlign,
  resolveGap,
  resolveJustify,
  stackStyle,
} from "./layout.ts"
import { space, TITLEBAR_CLEARANCE } from "./theme.ts"

describe("layout primitives", () => {
  test("gap tokens resolve onto the 4px space scale", () => {
    expect(GAP.none).toBe(0)
    expect(GAP.xs).toBe(space[1])
    expect(GAP.sm).toBe(space[2])
    expect(GAP.md).toBe(space[3])
    expect(GAP.lg).toBe(space[4])
    expect(GAP.xl).toBe(space[5])
    expect(GAP["2xl"]).toBe(space[6])
    expect(resolveGap("sm")).toBe(8)
    expect(resolveGap(10)).toBe(10)
    expect(resolveGap(-4)).toBe(0)
    expect(resolveGap()).toBe(GAP.md)
    expect(groupGap("sm")).toBe(16)
  })

  test("stack direction, alignment, and justification map to flex", () => {
    const row = stackStyle({ direction: "row", gap: "sm", align: "center", justify: "between" })
    expect(row.flexDirection).toBe("row")
    expect(row.alignItems).toBe(ALIGN.center)
    expect(row.justifyContent).toBe(JUSTIFY.between)
    expect(row.gap).toBe(8)
    expect(row.flexWrap).toBeUndefined()

    const column = stackStyle({ direction: "column", wrap: true, grow: true })
    expect(column.flexDirection).toBe("column")
    expect(column.alignItems).toBe(ALIGN.stretch)
    expect(column.flexWrap).toBe("wrap")
    expect(column.flexGrow).toBe(1)
    expect(column.minHeight).toBe(0)
    expect("flexGrow" in stackStyle()).toBe(false)
    expect("flexWrap" in stackStyle()).toBe(false)

    expect(resolveAlign("end")).toBe("flex-end")
    expect(resolveJustify("around")).toBe("space-around")
    expect(resolveGap("nope" as never)).toBe(GAP.md)
    expect(stackStyle({ direction: "row" }).alignItems).toBe(ALIGN.center)
    expect(stackStyle().flexDirection).toBe("column")
  })

  test("container kinds set page padding and optional titlebar clearance", () => {
    const page = containerStyle({ kind: "page" })
    expect(page.maxWidth).toBe(SCREEN.page.maxWidth)
    expect(page.paddingLeft).toBe(space[8])
    expect(page.paddingTop).toBe(space[6] + TITLEBAR_CLEARANCE)
    expect(page.gap).toBe(GAP.xl)

    const pane = containerStyle({ kind: "pane", titlebar: false })
    expect(pane.paddingTop).toBe(space[3])
    expect(pane.paddingLeft).toBe(space[5])

    const compact = containerStyle({ kind: "compact" })
    expect(compact.paddingLeft).toBe(space[3])
    expect(compact.gap).toBe(GAP.sm)
    expect(compact.paddingTop).toBe(space[3])

    const chrome = containerStyle({ kind: "chrome" })
    expect(chrome.paddingLeft).toBe(space[4])
    expect(chrome.paddingTop).toBe(space[2])
    expect(chrome.gap).toBe(GAP.md)

    const section = containerStyle({ kind: "section" })
    expect(section.paddingLeft).toBe(space[5])
    expect(section.paddingTop).toBe(space[5])
    expect(section.maxWidth).toBeUndefined()
  })
})
