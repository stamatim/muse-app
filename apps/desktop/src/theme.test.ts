import { describe, expect, test } from "bun:test"

import { ACCENT, C, color, measure, mixRgb, radius, space, type, visColor } from "./theme.ts"

const HEX = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/

describe("design tokens", () => {
  test("accent is the single brand blue", () => {
    expect(ACCENT).toBe("#007BFF")
    expect(color.accent).toBe("#007BFF")
    expect(C.accent).toBe("#007BFF")
  })

  test("neutrals are black, white, or gray — no warm leftover hues", () => {
    const neutrals = [
      color.black,
      color.white,
      color.canvas,
      color.sidebar,
      color.raised,
      color.divider,
      color.text,
      color.secondary,
      color.tertiary,
      color.muted,
      color.inverse,
    ]
    for (const value of neutrals) {
      expect(value).toMatch(HEX)
      const raw = value.slice(1)
      const r = Number.parseInt(raw.slice(0, 2), 16)
      const g = Number.parseInt(raw.slice(2, 4), 16)
      const b = Number.parseInt(raw.slice(4, 6), 16)
      expect(r).toBe(g)
      expect(g).toBe(b)
    }
  })

  test("legacy C aliases point at the new palette", () => {
    expect(C.canvas).toBe(color.canvas)
    expect(C.ghost).toBe(color.muted)
    expect(C.accentDim).toBe(color.accentMuted)
    expect(C.sidebarBorder).toBe(color.divider)
    expect(C.danger).toBe(color.white)
  })

  test("spacing, type, and radius scales are compact and even", () => {
    expect(space[1]).toBe(4)
    expect(space[2]).toBe(8)
    expect(space[4]).toBe(16)
    expect(type.size.body).toBe(13)
    expect(type.size.heading).toBe(20)
    expect(radius.md).toBe(8)
    expect(radius.lg).toBe(12)
    expect(measure.control).toBe(36)
    expect(measure.controlSm).toBe(32)
    expect(measure.icon).toBe(36)
    expect(type.size.bodyLg).toBe(14)
    expect(type.mono).toBeTruthy()
    expect(measure.durationCol).toBe(56)
    expect(measure.status).toBe(36)
    expect(measure.toast).toBe(320)
    expect(measure.palette).toBe(480)
    expect(measure.visMini).toBe(56)
  })

  test("mixRgb and visColor stay on the token hues", () => {
    expect(mixRgb("#000000", "#FFFFFF", 0)).toBe("#000000")
    expect(mixRgb("#000000", "#FFFFFF", 1)).toBe("#FFFFFF")
    expect(mixRgb("#000000", "#FFFFFF", 0.5)).toBe("#808080")
    expect(visColor(0)).toMatch(HEX)
    expect(visColor(1)).toMatch(HEX)
    expect(visColor(1).toUpperCase()).toBe(ACCENT)
  })

  test("text and control-edge pairs meet WCAG contrast on the surfaces they paint on", () => {
    const rgb = (hex: string) => [1, 3, 5, 7].map((i) => (i < hex.length ? Number.parseInt(hex.slice(i, i + 2), 16) : 255))
    /** Composite an alpha token onto an opaque surface. */
    const over = (fg: string, bg: string) => {
      const [fr, fg2, fb, fa] = rgb(fg)
      const [br, bg2, bb] = rgb(bg)
      const a = fa! / 255
      return [fr!, fg2!, fb!].map((value, i) => Math.round(value * a + [br!, bg2!, bb!][i]! * (1 - a)))
    }
    const lum = (channels: number[]) => {
      const [r, g, b] = channels.map((value) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
      return (hi! + 0.05) / (lo! + 0.05)
    }
    const surfaces = {
      canvas: rgb(color.canvas),
      sidebar: rgb(color.sidebar),
      raised: rgb(color.raised),
      selectedRow: over(color.rowSelected, color.canvas),
      focusedRow: over(color.overlayStrong, color.canvas),
    }
    for (const surface of Object.values(surfaces)) {
      expect(ratio(rgb(color.tertiary), surface)).toBeGreaterThanOrEqual(4.5)
    }
    expect(ratio(over(color.borderInput, color.raised), surfaces.raised)).toBeGreaterThanOrEqual(3)
    expect(ratio(over(color.activeFill, color.raised), surfaces.raised)).toBeGreaterThanOrEqual(3)
    expect(ratio(rgb(color.text), over(color.activeFill, color.raised))).toBeGreaterThanOrEqual(4.5)
  })

  test("desktop UI files do not hard-code hex colors", async () => {
    const glob = new Bun.Glob("**/*.{ts,tsx}")
    const allowed = new Set(["theme.ts", "theme.test.ts", "icons.ts", "focus-style.ts"])
    const offenders: string[] = []
    for await (const file of glob.scan(import.meta.dir)) {
      if (allowed.has(file)) continue
      const text = await Bun.file(`${import.meta.dir}/${file}`).text()
      if (/#[0-9A-Fa-f]{3,8}/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
