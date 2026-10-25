import { describe, expect, test } from "bun:test"

import { color, fill } from "../../theme.ts"
import { rowPaint } from "./list-row.tsx"
import { iconButtonPaint } from "./icon-button.tsx"

describe("list row paint precedence", () => {
  test("selected fill wins over focused; focus does not use the hover wash", () => {
    const both = rowPaint({ selected: true, focused: true })
    expect(both.fill).toBe(fill.selection)
    expect(both.fill).not.toBe(color.secondary)
    expect(both.fill).not.toBe(color.accent)
    expect(both.hover).toBe(fill.selection)
    expect(both.ring).toBe(true)

    const focused = rowPaint({ selected: false, focused: true })
    expect(focused.fill).toBe(fill.rowIdle)
    expect(focused.fill).not.toBe(color.secondary)
    expect(focused.fill).not.toBe(color.accent)
    expect(focused.hover).toBe(color.accent)
    expect(focused.ring).toBe(true)

    const selected = rowPaint({ selected: true, focused: false })
    expect(selected.fill).toBe(fill.selection)
    expect(selected.ring).toBe(false)

    const idle = rowPaint({ selected: false, focused: false })
    expect(idle.fill).toBe(fill.rowIdle)
    expect(idle.hover).toBe(color.accent)
  })
})

describe("icon button on-state", () => {
  test("active uses selection fill and primary icon, distinct from hover", () => {
    const on = iconButtonPaint("active")
    const ghost = iconButtonPaint("ghost")
    expect(on.fill).toBe(fill.selection)
    expect(on.fill).not.toBe(color.secondary)
    expect(on.fill).not.toBe(color.accent)
    expect(on.icon).toBe(color.primary)
    expect(on.hover).toBe(color.accent)
    expect(on.fill).not.toBe(on.hover)
    expect(ghost.fill).toBe("transparent")
    expect(ghost.hover).toBe(color.accent)
  })
})
