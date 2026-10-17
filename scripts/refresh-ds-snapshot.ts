#!/usr/bin/env bun
/**
 * Copy design-system sources into design/ds-snapshot, then regenerate the TS theme.
 *
 *   bun run ds:refresh-snapshot -- /path/to/design-system
 *
 * The GitHub App token for muse-app cannot read stamatim/design-system. Use a
 * local clone, or drop files into design/ds-snapshot by hand and run ds:sync-tokens.
 */

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { spawnSync } from "node:child_process"

const ROOT = resolve(import.meta.dir, "..")
const SNAPSHOT = join(ROOT, "design/ds-snapshot")

const argPath = process.argv.slice(2).find((arg) => !arg.startsWith("-"))
const source = argPath ? resolve(argPath) : process.env.MUSE_DESIGN_SYSTEM

if (!source) {
  console.error("usage: bun run ds:refresh-snapshot -- /path/to/design-system")
  process.exit(1)
}

const required = [
  ["apps/registry/public/r/tokens.json", "tokens.json"],
  ["apps/registry/styles/tokens.css", "tokens.css"],
] as const

for (const [rel] of required) {
  const path = join(source, rel)
  if (!existsSync(path)) {
    console.error(`missing ${rel} under ${source}`)
    process.exit(1)
  }
}

mkdirSync(SNAPSHOT, { recursive: true })
for (const [rel, dest] of required) {
  cpSync(join(source, rel), join(SNAPSHOT, dest))
}

const cssVarsPath = join(source, "apps/docs/examples/tokens/css-vars.ts")
if (existsSync(cssVarsPath)) {
  const src = await Bun.file(cssVarsPath).text()
  const start = src.indexOf('"hex":')
  const catalog = src.indexOf("\n  \"catalog\":")
  if (start >= 0 && catalog > start) {
    const json = src.slice(src.indexOf("{", start), catalog).trim().replace(/,$/, "")
    const hex = JSON.parse(json) as { light: Record<string, string>; dark: Record<string, string> }
    writeFileSync(join(SNAPSHOT, "hex.json"), `${JSON.stringify(hex, null, 2)}\n`)
  }
}

const sync = spawnSync("bun", [join(ROOT, "scripts/sync-ds-tokens.ts")], { stdio: "inherit" })
process.exit(sync.status ?? 1)
