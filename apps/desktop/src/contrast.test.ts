import { describe, expect, test } from "bun:test"

import { AA_TEXT, AA_UI, contrastRatio, passesAaText, passesAaUi } from "./contrast.ts"
import { color, fill } from "./theme.ts"

describe("WCAG AA contrast of the dark tokens", () => {
  test("body and muted text pass 4.5:1 on canvas, card, and raised", () => {
    for (const surface of [color.background, color.card, fill.raised, color.sidebar, color.secondary]) {
      expect(passesAaText(color.foreground, surface)).toBe(true)
      expect(passesAaText(color.mutedForeground, surface)).toBe(true)
      expect(contrastRatio(color.foreground, surface)).toBeGreaterThanOrEqual(AA_TEXT)
      expect(contrastRatio(color.mutedForeground, surface)).toBeGreaterThanOrEqual(AA_TEXT)
    }
  })

  test("primary label, destructive, and selection text stay readable", () => {
    expect(passesAaText(color.primaryForeground, color.primary)).toBe(true)
    expect(passesAaText(color.destructive, color.background)).toBe(true)
    expect(passesAaText(color.foreground, fill.selection)).toBe(true)
    expect(contrastRatio(color.input, color.background)).toBeGreaterThanOrEqual(AA_UI)
    expect(contrastRatio(color.ring, color.background)).toBeGreaterThanOrEqual(AA_UI)
    expect(contrastRatio(color.border, color.background)).toBeLessThan(AA_UI)
  })

  test("selected and hover are not the same wash", () => {
    expect(fill.selection).not.toBe(color.accent)
    expect(fill.selection).not.toBe(fill.rowIdle)
    expect(fill.raised).not.toBe(color.card)
    expect(fill.raisedHover).not.toBe(fill.raised)
    expect(fill.raisedHover).not.toBe(color.accent)
    expect(fill.rowIdle).toBe(color.background)
  })
})
