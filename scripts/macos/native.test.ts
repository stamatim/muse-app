import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { describe, expect, test } from "bun:test"

import { dmgFileName } from "./dmg.ts"
import { EXIT, PackageError } from "./errors.ts"
import { findDarwinAddon, findGpuixDarwinAddon } from "./native.ts"

describe("native locate", () => {
  test("dmg name is versioned darwin arch", () => {
    expect(dmgFileName("0.1.0", "arm64")).toBe("Muse-0.1.0-darwin-arm64.dmg")
  })

  test("findDarwinAddon explains a missing macOS .node", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-no-node-"))
    try {
      findDarwinAddon(dir, "identity", "arm64")
      throw new Error("expected throw")
    } catch (cause) {
      expect(cause).toBeInstanceOf(PackageError)
      expect((cause as PackageError).exitCode).toBe(EXIT.missing)
      expect((cause as PackageError).message).toContain("identity.darwin-arm64.node")
    }
    rmSync(dir, { recursive: true, force: true })
  })

  test("findGpuixDarwinAddon finds bun's nested store layout", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-gpuix-"))
    const addon = join(
      root,
      "node_modules/.bun/@gpuix+native-darwin-arm64@0.7.0/node_modules/@gpuix/native-darwin-arm64/gpuix-native.darwin-arm64.node",
    )
    mkdirSync(dirname(addon), { recursive: true })
    writeFileSync(addon, "fake-gpuix")
    expect(findGpuixDarwinAddon(root, "arm64")).toBe(addon)
    rmSync(root, { recursive: true, force: true })
  })

  test("findGpuixDarwinAddon finds the file next to @gpuix/native", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-gpuix-sib-"))
    const nativeDir = join(root, "node_modules/.bun/@gpuix+native@0.7.0/node_modules/@gpuix/native")
    const sibling = join(
      root,
      "node_modules/.bun/@gpuix+native@0.7.0/node_modules/@gpuix/native-darwin-arm64/gpuix-native.darwin-arm64.node",
    )
    mkdirSync(nativeDir, { recursive: true })
    writeFileSync(join(nativeDir, "index.js"), "module.exports = {}\n")
    mkdirSync(dirname(sibling), { recursive: true })
    writeFileSync(sibling, "fake-gpuix")
    expect(findGpuixDarwinAddon(root, "arm64")).toBe(sibling)
    rmSync(root, { recursive: true, force: true })
  })
})
