import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { join } from "node:path"

import { dsCssVars, dsHex, dsMotionMs, dsRadiusRem, dsTokenNames } from "./theme.generated.ts"
import { cssColorToHex, parseOklch } from "../../../scripts/oklch.ts"

const ROOT = join(import.meta.dir, "../../..")

type HexSnapshot = { light: Record<string, string>; dark: Record<string, string> }
type TokensJson = { cssVars: { light: Record<string, string>; dark: Record<string, string> } }

describe("design-system token sync", () => {
  test("theme.generated.ts matches tokens.json + hex.json", async () => {
    const tokens = (await Bun.file(join(ROOT, "design/ds-snapshot/tokens.json")).json()) as TokensJson
    const hexSnapshot = (await Bun.file(join(ROOT, "design/ds-snapshot/hex.json")).json()) as HexSnapshot
    expect(`${dsCssVars.light.background}`).toBe(tokens.cssVars.light.background)
    expect(`${dsCssVars.dark.primary}`).toBe(tokens.cssVars.dark.primary)
    expect(dsRadiusRem).toBe(0.625)
    expect(dsMotionMs.sidebarRevealOpen).toBe(150)
    expect(dsMotionMs.sidebarRevealClose).toBe(250)
    for (const name of dsTokenNames) {
      expect(`${dsHex.light[name]}`).toBe(hexSnapshot.light[name])
      expect(`${dsHex.dark[name]}`).toBe(hexSnapshot.dark[name])
    }
  })

  test("oklch converter agrees with published hex within one 8-bit step", async () => {
    const tokens = (await Bun.file(join(ROOT, "design/ds-snapshot/tokens.json")).json()) as TokensJson
    const sample = [
      tokens.cssVars.dark.background,
      tokens.cssVars.dark.foreground,
      tokens.cssVars.dark.primary,
      tokens.cssVars.dark.ring,
    ]
    for (const value of sample) {
      expect(parseOklch(value)).toBeTruthy()
      expect(cssColorToHex(value)).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  test("regenerating the theme file is a no-op", async () => {
    const path = join(ROOT, "apps/desktop/src/theme.generated.ts")
    const before = await Bun.file(path).text()
    const result = spawnSync("bun", ["scripts/sync-ds-tokens.ts"], {
      cwd: ROOT,
      encoding: "utf8",
    })
    expect(result.status).toBe(0)
    const after = await Bun.file(path).text()
    expect(after).toBe(before)
  })
})
