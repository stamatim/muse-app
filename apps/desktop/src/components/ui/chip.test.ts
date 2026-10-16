import { describe, expect, test } from "bun:test"

import { color, fill, radius } from "../../theme.ts"

describe("chip / badge contract", () => {
  test("quality and speed chips share pill radius and design-system fills", () => {
    expect(radius.full).toBe(999)
    expect(color.primary).toBe("#dbdee5")
    expect(color.secondary).toBe("#23262d")
    expect(fill.destructive).not.toBe(color.destructive)
  })
})
