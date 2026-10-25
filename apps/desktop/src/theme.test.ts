import { describe, expect, test } from "bun:test"

import { C, appearance, color, fill, measure, mixRgb, radius, space, type, visColor, wash } from "./theme.ts"
import { dsHex, dsRadiusRem, dsTokenNames } from "./theme.generated.ts"

const HEX = /^#[0-9a-f]{6}$/

describe("design-system tokens", () => {
  test("Muse is the dark appearance; design-system hex wins over #007BFF", () => {
    expect(appearance).toBe("dark")
    expect(color.background).toBe(dsHex.dark.background)
    expect(color.background).toBe("#0b0d13")
    expect(color.foreground).toBe("#f8fafe")
    expect(color.primary).toBe("#dbdee5")
    expect(color.primaryForeground).toBe("#0b0d13")
    expect(color.accent).toBe("#23262d")
    expect(color.ring).toBe("#70737b")
    expect(color.sidebarPrimary).toBe("#1447e6")
    expect(color.destructive).toBe("#ff6467")
    expect(color.canvas).toBe(color.background)
    expect(color.text).toBe(color.foreground)
    expect(`${color.background}${color.primary}${color.accent}`).not.toContain("007BFF")
    expect(`${color.background}${color.primary}${color.accent}`).not.toContain("007bff")
  })

  test("every snapshot color token is a 6-digit hex on both appearances", () => {
    expect(dsTokenNames.length).toBeGreaterThan(20)
    for (const name of dsTokenNames) {
      expect(dsHex.light[name as keyof typeof dsHex.light]).toMatch(HEX)
      expect(dsHex.dark[name as keyof typeof dsHex.dark]).toMatch(HEX)
    }
  })

  test("border roles are four jobs, not one tint", () => {
    expect(color.borderSubtle).not.toBe(color.border)
    expect(color.border).not.toBe(color.borderStrong)
    expect(color.borderStrong).not.toBe(color.input)
    expect(color.separator).toBe(color.borderSubtle)
    expect(color.sidebarBorder).toBe(color.borderSubtle)
  })

  test("legacy C aliases point at design-system roles", () => {
    expect(C.canvas).toBe(color.background)
    expect(C.ghost).toBe(color.mutedForeground)
    expect(C.accent).toBe(color.primary)
    expect(C.danger).toBe(color.destructive)
    expect(C.sidebarBorder).toBe(color.sidebarBorder)
  })

  test("spacing, type, and radius follow the 4px scale and --radius 0.625rem", () => {
    expect(space[1]).toBe(4)
    expect(space[2]).toBe(8)
    expect(space[4]).toBe(16)
    expect(type.size.body).toBe(13)
    expect(type.size.heading).toBe(20)
    expect(dsRadiusRem).toBe(0.625)
    expect(radius.sm).toBe(6)
    expect(radius.md).toBe(8)
    expect(radius.lg).toBe(10)
    expect(radius.xl).toBe(14)
    expect(measure.control).toBe(40)
    expect(measure.button).toBe(36)
    expect(measure.controlSm).toBe(32)
    expect(measure.iconXs).toBe(24)
    expect(measure.icon).toBe(36)
    expect(measure.slim).toBe(18)
    expect(measure.buttonPad).toBe(10)
    expect(measure.segmentPad).toBe(3)
    expect(measure.playhead).toBe(2)
    expect(measure.queueMax).toBe(240)
    expect(measure.menuMax).toBe(320)
    expect(measure.paletteMax).toBe(420)
    expect(type.size.bodyLg).toBe(14)
    expect(type.mono).toBeTruthy()
    expect(measure.durationCol).toBe(56)
    expect(measure.status).toBe(36)
  })

  test("surface mixes keep hierarchy without a second hue", () => {
    expect(fill.rowIdle).toBe(color.background)
    expect(fill.raised).not.toBe(color.card)
    expect(fill.raised).not.toBe(color.popover)
    expect(fill.selection).not.toBe(color.accent)
    expect(fill.secondaryHover).not.toBe(color.secondary)
    expect(fill.raisedHover).not.toBe(fill.raised)
    expect(fill.raisedHover).not.toBe(color.accent)
  })

  test("mixRgb, wash, and visColor stay on token hues", () => {
    expect(mixRgb("#000000", "#ffffff", 0)).toBe("#000000")
    expect(mixRgb("#000000", "#ffffff", 1)).toBe("#ffffff")
    expect(mixRgb("#000000", "#ffffff", 0.5)).toBe("#808080")
    expect(wash(color.background, color.destructive, 0.2)).toBe(fill.destructive)
    expect(visColor(0)).toMatch(HEX)
    expect(visColor(1).toLowerCase()).toBe(color.primary)
  })

  test("text and control-edge pairs meet WCAG contrast on the surfaces they paint on", () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const lum = (hex: string) => {
      const [r, g, b] = rgb(hex).map((value) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
      return (hi! + 0.05) / (lo! + 0.05)
    }
    // Secondary text lands on the canvas, panes, menus, a hovered row and a selected row.
    for (const surface of [color.background, color.card, color.sidebar, fill.raised, color.accent, fill.selection]) {
      expect(ratio(color.mutedForeground, surface)).toBeGreaterThanOrEqual(4.5)
    }
    // Field and switch edges, and the focus ring, against the panes they sit on (WCAG 1.4.11).
    for (const surface of [color.background, color.card]) {
      expect(ratio(color.input, surface)).toBeGreaterThanOrEqual(3)
      expect(ratio(color.ring, surface)).toBeGreaterThanOrEqual(3)
    }
  })

  test("desktop UI files do not hard-code hex colors", async () => {
    const glob = new Bun.Glob("**/*.{ts,tsx}")
    const allowed = new Set([
      "theme.ts",
      "theme.test.ts",
      "theme.generated.ts",
      "tokens-sync.test.ts",
      "icons.ts",
      "focus-style.ts",
    ])
    const offenders: string[] = []
    for await (const file of glob.scan(import.meta.dir)) {
      if (allowed.has(file)) continue
      const text = await Bun.file(`${import.meta.dir}/${file}`).text()
      if (/#[0-9A-Fa-f]{3,8}/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
