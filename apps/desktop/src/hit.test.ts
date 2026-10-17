import { describe, expect, test } from "bun:test"

import { hitBox, hitStyle, isHitFill, passthrough } from "./hit.ts"
import { color } from "./theme.ts"

describe("GPUI hit-testing contracts", () => {
  test("transparent is not a hit fill; a role hex is", () => {
    expect(isHitFill("transparent")).toBe(false)
    expect(isHitFill("")).toBe(false)
    expect(isHitFill(undefined)).toBe(false)
    expect(isHitFill(color.background)).toBe(true)
    expect(isHitFill(color.card)).toBe(true)
  })

  test("hitStyle always positions; it only paints a real fill", () => {
    expect(hitStyle().position).toBe("relative")
    expect("backgroundColor" in hitStyle()).toBe(false)
    expect(hitStyle("transparent").backgroundColor).toBeUndefined()
    expect(hitStyle(color.card).backgroundColor).toBe(color.card)
    expect(hitBox.position).toBe("relative")
  })

  test("passthrough is pointer-events none so a painted child cannot steal the parent click", () => {
    expect(passthrough.pointerEvents).toBe("none")
  })
})
