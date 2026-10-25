import { describe, expect, test } from "bun:test"

import { expandHit, hitBox, hitStyle, isHitFill, passthrough } from "./hit.ts"
import { color, measure } from "./theme.ts"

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

  test("expandHit grows a 24/32 visual to the 40px floor without changing layout size", () => {
    expect(expandHit(24)).toEqual({ visual: 24, hit: measure.control, inset: (24 - 40) / 2 })
    expect(expandHit(32)).toEqual({ visual: 32, hit: measure.control, inset: (32 - 40) / 2 })
    expect(expandHit(40)).toEqual({ visual: 40, hit: 40, inset: 0 })
  })
})
