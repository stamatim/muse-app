#!/usr/bin/env bun
/**
 * Generate apps/desktop/src/theme.generated.ts from design/ds-snapshot.
 * gpuix cannot consume CSS; this is the only path from the design system into Muse.
 */

import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { cssColorToHex, parseMs, parseRem } from "./oklch.ts"

const ROOT = resolve(import.meta.dir, "..")
const SNAPSHOT = join(ROOT, "design/ds-snapshot")
const OUT = join(ROOT, "apps/desktop/src/theme.generated.ts")

type CssVars = Record<string, string>
type TokensJson = {
  cssVars?: {
    light?: CssVars
    dark?: CssVars
  }
}

const COLOR_SKIP = new Set(["radius", "sidebar-reveal-open-delay", "sidebar-reveal-close-delay"])

const loadJson = async <T>(path: string): Promise<T> => JSON.parse(await Bun.file(path).text()) as T

const camel = (name: string): string =>
  name.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())

const emitRecord = (values: Record<string, string>, indent = 2): string => {
  const pad = " ".repeat(indent)
  const lines = Object.entries(values).map(([key, value]) => `${pad}${JSON.stringify(key)}: ${JSON.stringify(value)},`)
  return `{\n${lines.join("\n")}\n${" ".repeat(indent - 2)}}`
}

const colorVars = (vars: CssVars): CssVars => {
  const out: CssVars = {}
  for (const [key, value] of Object.entries(vars)) {
    if (COLOR_SKIP.has(key)) continue
    if (parseMs(value) != null) continue
    out[key] = value
  }
  return out
}

const toHexMap = (vars: CssVars, published?: CssVars): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(colorVars(vars))) {
    out[key] = published?.[key] ? published[key].toLowerCase() : cssColorToHex(value)
  }
  return out
}

const main = async () => {
  const tokens = await loadJson<TokensJson>(join(SNAPSHOT, "tokens.json"))
  const light = tokens.cssVars?.light
  const dark = tokens.cssVars?.dark
  if (!light || !dark) throw new Error("tokens.json is missing cssVars.light / cssVars.dark")

  let published: { light?: CssVars; dark?: CssVars } = {}
  try {
    published = await loadJson(join(SNAPSHOT, "hex.json"))
  } catch {
    published = {}
  }

  const radiusRem = parseRem(light.radius ?? "") ?? 0.625
  const motion = {
    sidebarRevealOpen: parseMs(light["sidebar-reveal-open-delay"] ?? dark["sidebar-reveal-open-delay"] ?? "") ?? 150,
    sidebarRevealClose: parseMs(light["sidebar-reveal-close-delay"] ?? dark["sidebar-reveal-close-delay"] ?? "") ?? 250,
  }

  const lightHex = toHexMap(light, published.light)
  const darkHex = toHexMap(dark, published.dark)
  const names = Object.keys(colorVars(dark))

  const body = `/* Generated from design/ds-snapshot by scripts/sync-ds-tokens.ts. Do not edit by hand. */

export const DS_SNAPSHOT = "design/ds-snapshot/tokens.json"

export const dsTokenNames = ${JSON.stringify(names, null, 2)} as const

export type DsTokenName = (typeof dsTokenNames)[number]

export const dsCssVars = {
  light: ${emitRecord(light)},
  dark: ${emitRecord(dark)},
} as const

export const dsHex = {
  light: ${emitRecord(lightHex)},
  dark: ${emitRecord(darkHex)},
} as const

/** \`--radius\` from tokens.css. gpuix paints px; Muse assumes a 16px root. */
export const dsRadiusRem = ${radiusRem}

export const dsMotionMs = {
  sidebarRevealOpen: ${motion.sidebarRevealOpen},
  sidebarRevealClose: ${motion.sidebarRevealClose},
} as const

export const dsCamel = ${JSON.stringify(
    Object.fromEntries(names.map((name) => [camel(name), name])),
    null,
    2,
  )} as const
`

  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${body.trim()}\n`)
  console.log(`wrote ${OUT} (${names.length} color tokens, radius ${radiusRem}rem)`)
}

await main()
