import { existsSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import type { Arch } from "./config.ts"
import { gpuixDarwinPackage, napiDarwinSuffix } from "./config.ts"
import { EXIT, PackageError } from "./errors.ts"

export type LocatedNative = {
  destName: string
  source: string
}

const firstExisting = (candidates: string[]): string | null => {
  for (const path of candidates) {
    if (existsSync(path)) return path
  }
  return null
}

export const findDarwinAddon = (dir: string, name: string, arch: Arch): string => {
  const suffix = napiDarwinSuffix(arch)
  const found = firstExisting([join(dir, `${name}.${suffix}.node`), join(dir, `${name}.node`)])
  if (!found) {
    throw new PackageError(
      `Missing ${name}.${suffix}.node in ${dir}. Build natives on macOS with bun run native:build:release.`,
      EXIT.missing,
    )
  }
  return found
}

const nodeFilesIn = (dir: string): string[] => {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".node"))
    .map((file) => join(dir, file))
}

export const findGpuixDarwinAddon = (repoRoot: string, arch: Arch): string => {
  const requireFromDesktop = createRequire(join(repoRoot, "apps/desktop/package.json"))
  const pkg = gpuixDarwinPackage(arch)
  try {
    const packageJson = requireFromDesktop.resolve(`${pkg}/package.json`)
    const dir = dirname(packageJson)
    const nodes = nodeFilesIn(dir)
    if (nodes[0]) return nodes[0]
  } catch {
    // optional platform package not installed on this host
  }
  const suffix = napiDarwinSuffix(arch)
  const nested = firstExisting([
    join(repoRoot, "node_modules", pkg, `gpuix-native.${suffix}.node`),
    join(repoRoot, "apps/desktop/node_modules", pkg, `gpuix-native.${suffix}.node`),
  ])
  if (nested) return nested
  throw new PackageError(
    `Missing ${pkg} (gpuix Metal renderer for ${arch}). bun install on macOS pulls @gpuix/native-darwin-arm64. Intel Macs are not a v1 target (@gpuix/native 0.7 has no darwin-x64 extra).`,
    EXIT.missing,
  )
}

export const locatePackagedNatives = (repoRoot: string, arch: Arch): LocatedNative[] => {
  const identity = findDarwinAddon(join(repoRoot, "native/identity"), "identity", arch)
  const player = findDarwinAddon(join(repoRoot, "native/player"), "player", arch)
  const gpuix = findGpuixDarwinAddon(repoRoot, arch)
  return [
    { destName: "identity.node", source: identity },
    { destName: "player.node", source: player },
    { destName: "gpuix-native.node", source: gpuix },
  ]
}
