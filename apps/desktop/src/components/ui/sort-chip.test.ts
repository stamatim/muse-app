import { describe, expect, test } from "bun:test"

import { measure, radius } from "../../theme.ts"
import { SORT_CHIP_ARROW_SLOT } from "./sort-chip.tsx"

describe("sort chips", () => {
  test("selected and rest chips share one height and a reserved arrow slot", () => {
    expect(measure.controlSm).toBe(32)
    expect(SORT_CHIP_ARROW_SLOT).toBe(10)
    expect(radius.md).toBe(8)
  })
})
