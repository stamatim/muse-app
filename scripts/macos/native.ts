import { existsSync, readdirSync } from "node:fs"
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

const walkNamed = (root: string, fileName: string): string[] => {
  const hits: string[] = []
  const visit = (dir: string, depth: number) => {
    if (depth > 16) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.name === fileName && !entry.isDirectory()) {
        hits.push(path)
        continue
      }
      if (entry.isDirectory()) visit(path, depth + 1)
    }
  }
  if (existsSync(root)) visit(root, 0)
  return hits
}

const resolveFrom = (specifier: string, fromDir: string): string | null => {
  try {
    return Bun.resolveSync(specifier, fromDir)
  } catch {
    return null
  }
}

export const findGpuixDarwinAddon = (repoRoot: string, arch: Arch): string => {
  const pkg = gpuixDarwinPackage(arch)
  const suffix = napiDarwinSuffix(arch)
  const fileName = `gpuix-native.${suffix}.node`
  const desktopDir = join(repoRoot, "apps/desktop")
  const candidates: string[] = []

  const fromPkg = resolveFrom(`${pkg}/package.json`, desktopDir) ?? resolveFrom(pkg, desktopDir)
  if (fromPkg) {
    candidates.push(...nodeFilesIn(dirname(fromPkg)), join(dirname(fromPkg), fileName))
  }

  const gpuixNative = resolveFrom("@gpuix/native", desktopDir)
  if (gpuixNative) {
    const nativeDir = dirname(gpuixNative)
    candidates.push(
      join(nativeDir, fileName),
      join(nativeDir, pkg, fileName),
      join(nativeDir, "node_modules", pkg, fileName),
      join(nativeDir, "..", pkg, fileName),
    )
    candidates.push(...nodeFilesIn(join(nativeDir, "..", pkg)))
  }

  candidates.push(
    join(repoRoot, "node_modules", pkg, fileName),
    join(repoRoot, "apps/desktop/node_modules", pkg, fileName),
    join(repoRoot, "node_modules/@gpuix/native", fileName),
  )

  const found =
    firstExisting(candidates) ??
    walkNamed(join(repoRoot, "node_modules"), fileName)[0] ??
    walkNamed(join(repoRoot, "apps/desktop/node_modules"), fileName)[0]

  if (found) return found

  throw new PackageError(
    `Missing ${fileName} (${pkg}). bun install on macOS must pull the gpuix Metal addon. Intel Macs are not a v1 target.`,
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
