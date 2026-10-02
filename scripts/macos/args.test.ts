import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { helpText, parseArgs, resolveArgs } from "./args.ts"
import { EXIT, PackageError } from "./errors.ts"

describe("package-macos args", () => {
  test("help text names dmg, refuses fake images, and excludes brew/auto-update/windows", () => {
    const text = helpText()
    expect(text).toContain("--format <app|dmg>")
    expect(text).toContain("fake .dmg")
    expect(text).toContain("Homebrew")
    expect(text).toContain("auto-update")
    expect(text).toContain("Windows")
    expect(text).toContain("Electron")
    expect(text).toContain("bun run package:macos")
  })

  test("unknown flag is a usage error", () => {
    try {
      parseArgs(["--msi"])
      throw new Error("expected throw")
    } catch (cause) {
      expect(cause).toBeInstanceOf(PackageError)
      expect((cause as PackageError).exitCode).toBe(EXIT.usage)
    }
  })

  test("bad --format is usage", () => {
    expect(() => parseArgs(["--format", "exe"])).toThrow(/app or dmg/)
  })

  test("defaults to dmg on macOS and refuses Linux without --stub", () => {
    const parsed = parseArgs([])
    const mac = resolveArgs(parsed, { platform: "darwin", arch: "arm64" }, { version: "0.1.0", outDir: "dist/macos" })
    expect(mac.format).toBe("dmg")
    expect(mac.arch).toBe("arm64")
    expect(() =>
      resolveArgs(parsed, { platform: "linux", arch: "x64" }, { version: "0.1.0", outDir: "dist/macos" }),
    ).toThrow(/not macOS/)
  })

  test("Windows is rejected", () => {
    try {
      resolveArgs(parseArgs([]), { platform: "win32", arch: "x64" }, { version: "0.1.0", outDir: "out" })
      throw new Error("expected throw")
    } catch (cause) {
      expect(cause).toBeInstanceOf(PackageError)
      expect((cause as PackageError).exitCode).toBe(EXIT.windows)
    }
  })

  test("--stub never implies dmg", () => {
    const resolved = resolveArgs(parseArgs(["--stub"]), { platform: "linux", arch: "x64" }, {
      version: "0.1.0",
      outDir: "dist/macos",
    })
    expect(resolved.format).toBe("app")
    expect(resolved.stub).toBe(true)
    expect(resolved.skipCompile).toBe(true)
    expect(() =>
      resolveArgs(parseArgs(["--stub", "--format", "dmg"]), { platform: "darwin", arch: "arm64" }, {
        version: "0.1.0",
        outDir: "out",
      }),
    ).toThrow(/never writes a \.dmg/)
  })

  test("--format dmg on Linux is exit 3", () => {
    try {
      resolveArgs(parseArgs(["--format", "dmg"]), { platform: "linux", arch: "x64" }, {
        version: "0.1.0",
        outDir: "out",
      })
      throw new Error("expected throw")
    } catch (cause) {
      expect(cause).toBeInstanceOf(PackageError)
      expect((cause as PackageError).exitCode).toBe(EXIT.notMacos)
      expect((cause as PackageError).message).toContain("fake .dmg")
    }
  })

  test("codesign identity falls back to env", () => {
    const resolved = resolveArgs(parseArgs(["--stub"]), { platform: "linux", arch: "x64" }, {
      version: "1.2.3",
      outDir: "/tmp/out",
      codesignEnv: "Developer ID Application: Stamati",
    })
    expect(resolved.codesign).toBe("Developer ID Application: Stamati")
    expect(resolved.version).toBe("1.2.3")
  })
})

describe("package-macos CLI", () => {
  const repo = join(import.meta.dir, "../..")

  test("--help exits 0", async () => {
    const proc = Bun.spawn(["bun", "scripts/package-macos.ts", "--help"], {
      cwd: repo,
      stdout: "pipe",
      stderr: "pipe",
    })
    const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
    expect(code).toBe(0)
    expect(stdout).toContain("private .app / .dmg")
  })

  test("dmg on Linux writes no file and exits 3", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-dmg-refuse-"))
    const dmg = join(dir, "Muse-0.1.0-darwin-arm64.dmg")
    const proc = Bun.spawn(
      ["bun", "scripts/package-macos.ts", "--format", "dmg", "--out-dir", dir, "--version", "0.1.0"],
      { cwd: repo, stdout: "pipe", stderr: "pipe" },
    )
    const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
    expect(code).toBe(EXIT.notMacos)
    expect(existsSync(dmg)).toBe(false)
    expect(readdirSync(dir)).not.toContain("Muse-0.1.0-darwin-arm64.dmg")
    expect(stderr).toContain("fake .dmg")
    rmSync(dir, { recursive: true, force: true })
  })
})
