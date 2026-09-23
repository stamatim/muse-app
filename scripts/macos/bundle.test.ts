import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { appBundlePaths, assembleApp, infoPlist, verifyAppBundle } from "./bundle.ts"
import { BUNDLE_ID } from "./config.ts"
import { createDmg } from "./dmg.ts"
import { EXIT, PackageError } from "./errors.ts"

const tempDir = () => mkdtempSync(join(tmpdir(), "muse-bundle-"))

describe("macOS app bundle", () => {
  test("Info.plist identifies Muse and has no auto-update keys", () => {
    const plist = infoPlist("0.1.0")
    expect(plist).toContain(BUNDLE_ID)
    expect(plist).toContain("<string>Muse</string>")
    expect(plist).toContain("0.1.0")
    expect(plist).not.toContain("SUFeedURL")
    expect(plist).not.toContain("Sparkle")
    expect(plist).not.toContain("SUEnableAutomaticChecks")
  })

  test("assembles Contents/MacOS/Muse plus copied natives", () => {
    const dir = tempDir()
    const binary = join(dir, "payload")
    writeFileSync(binary, "#!/bin/sh\necho muse\n")
    chmodSync(binary, 0o755)
    const identity = join(dir, "identity.darwin-arm64.node")
    writeFileSync(identity, "fake-native")
    const appPath = join(dir, "Muse.app")
    assembleApp({
      appPath,
      binary,
      version: "0.1.0",
      natives: [{ destName: "identity.node", source: identity }],
    })
    verifyAppBundle(appPath)
    const paths = appBundlePaths(appPath)
    expect(readFileSync(paths.executable, "utf8")).toContain("echo muse")
    expect(existsSync(join(paths.native, "identity.node"))).toBe(true)
    expect(readFileSync(paths.infoPlist, "utf8")).toContain(BUNDLE_ID)
    rmSync(dir, { recursive: true, force: true })
  })

  test("CLI --stub writes a layout-only .app on this host", async () => {
    const dir = tempDir()
    const proc = Bun.spawn(["bun", "scripts/package-macos.ts", "--stub", "--out-dir", dir, "--version", "0.1.0"], {
      cwd: join(import.meta.dir, "../.."),
      stdout: "pipe",
      stderr: "pipe",
    })
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    expect(code).toBe(0)
    expect(stdout.trim()).toContain("Muse.app")
    expect(stderr).toContain("stub: true")
    verifyAppBundle(join(dir, "Muse.app"))
    expect(existsSync(join(dir, "Muse-0.1.0-darwin-arm64.dmg"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("dmg", () => {
  test("createDmg refuses Linux and does not write a file", async () => {
    const dir = tempDir()
    const dmgPath = join(dir, "Muse-0.1.0-darwin-arm64.dmg")
    writeFileSync(join(dir, "dummy"), "x")
    try {
      await createDmg({ appPath: join(dir, "dummy"), dmgPath })
      throw new Error("expected throw")
    } catch (cause) {
      expect(cause).toBeInstanceOf(PackageError)
      expect((cause as PackageError).exitCode).toBe(EXIT.notMacos)
      expect((cause as PackageError).message).toContain("fake .dmg")
    }
    expect(existsSync(dmgPath)).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})
