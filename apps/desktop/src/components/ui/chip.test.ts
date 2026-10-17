import { describe, expect, test } from "bun:test"

import { color, fill, radius } from "../../theme.ts"

describe("chip / badge contract", () => {
  test("quality and speed chips share pill radius and design-system fills", () => {
    expect(radius.full).toBe(999)
    expect(color.primary).not.toBe(color.background)
    expect(color.primaryForeground).toBe(color.background)
    expect(color.secondary).toBe(color.accent)
    expect(fill.destructive).not.toBe(color.destructive)
  })
})
