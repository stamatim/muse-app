import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { dmgFileName } from "./dmg.ts"
import { EXIT, PackageError } from "./errors.ts"
import { findDarwinAddon } from "./native.ts"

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
})
