import { describe, expect, test } from "bun:test"

import { stepEnabled } from "./menu-nav.ts"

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
})
