import { EXIT, PackageError } from "./errors.ts"

export type Format = "app" | "dmg"
export type Arch = "arm64" | "x64"

export type PackageArgs = {
  help: boolean
  dryRun: boolean
  stub: boolean
  skipCompile: boolean
  skipNative: boolean
  fetchYtDlp: boolean
  format: Format | null
  arch: Arch | null
  outDir: string | null
  version: string | null
  binary: string | null
  codesign: string | null
}

export type HostInfo = {
  platform: NodeJS.Platform
  arch: string
}

export type ResolvedPackage = {
  help: boolean
  dryRun: boolean
  stub: boolean
  skipCompile: boolean
  skipNative: boolean
  fetchYtDlp: boolean
  format: Format
  arch: Arch
  outDir: string
  version: string
  binary: string | null
  codesign: string | null
}

const USAGE = `Muse macOS packager — private .app / .dmg for DJ friends.

Usage:
  bun scripts/package-macos.ts [options]
  bun run package:macos -- [options]

Builds a Mac app bundle from the gpuix desktop entry (Bun --compile) and,
on macOS, a real UDZO .dmg with hdiutil. Does not emit a fake .dmg on Linux.

Not in v1: Homebrew, auto-update, Windows, Electron, mix graph.

Options:
  --format <app|dmg>     dmg includes the .app. Default: dmg on macOS.
                         dmg is refused on Linux (no hdiutil).
  --arch <arm64|x64>     Default: host arch on macOS, arm64 otherwise.
                         v1 friends build is Apple Silicon (arm64).
  --out-dir <path>       Default: dist/macos
  --version <semver>     Default: apps/desktop/package.json version
  --skip-compile         Reuse --binary (or dist/macos/Muse) instead of bun --compile
  --skip-native          Do not rebuild napi crates
  --stub                 Layout-only .app for tests. Not a shippable Mac app.
                         Implies --format app. Never produces a .dmg.
  --binary <path>        Executable to copy into Contents/MacOS/Muse
  --codesign <identity>  codesign -s <identity> (macOS only).
                         Env fallback: MUSE_CODESIGN_IDENTITY
  --fetch-yt-dlp         Download official yt-dlp_macos into Contents/Resources/bin
  --dry-run              Print the plan; write nothing
  -h, --help             Show this help

Examples:
  bun run package:macos
      On a Mac: release natives, compile, Muse.app, Muse-<ver>-darwin-arm64.dmg

  bun run package:macos -- --fetch-yt-dlp --codesign "Developer ID Application: Name (TEAMID)"
      Same, with ingest binary inside the bundle and Developer ID signing.
      No notarization unless you run notarytool yourself (see README).

  bun run package:macos -- --stub --out-dir /tmp/muse-app-layout
      Any OS: write Info.plist + bundle folders. For tests, not for friends.

  bun run package:macos -- --format dmg
      On Linux: exits 3, writes no .dmg.

Exit codes:
  0  ok
  1  unexpected failure
  2  usage (unknown flag or bad value)
  3  not macOS (dmg / real package requested on Linux)
  4  Windows (unsupported)
  5  missing native addon, compiler, or hdiutil
`

export const helpText = (): string => USAGE

const takeValue = (argv: string[], i: number, flag: string): [string, number] => {
  const next = argv[i + 1]
  if (!next || next.startsWith("-")) {
    throw new PackageError(`${flag} needs a value. Try --help.`, EXIT.usage)
  }
  return [next, i + 1]
}

export const parseArgs = (argv: string[]): PackageArgs => {
  const parsed: PackageArgs = {
    help: false,
    dryRun: false,
    stub: false,
    skipCompile: false,
    skipNative: false,
    fetchYtDlp: false,
    format: null,
    arch: null,
    outDir: null,
    version: null,
    binary: null,
    codesign: null,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "-h" || arg === "--help") {
      parsed.help = true
      continue
    }
    if (arg === "--dry-run") {
      parsed.dryRun = true
      continue
    }
    if (arg === "--stub") {
      parsed.stub = true
      continue
    }
    if (arg === "--skip-compile") {
      parsed.skipCompile = true
      continue
    }
    if (arg === "--skip-native") {
      parsed.skipNative = true
      continue
    }
    if (arg === "--fetch-yt-dlp") {
      parsed.fetchYtDlp = true
      continue
    }
    if (arg === "--format") {
      const [value, next] = takeValue(argv, i, "--format")
      if (value !== "app" && value !== "dmg") {
        throw new PackageError(`--format must be app or dmg, not ${value}.`, EXIT.usage)
      }
      parsed.format = value
      i = next
      continue
    }
    if (arg === "--arch") {
      const [value, next] = takeValue(argv, i, "--arch")
      if (value !== "arm64" && value !== "x64") {
        throw new PackageError(`--arch must be arm64 or x64, not ${value}.`, EXIT.usage)
      }
      parsed.arch = value
      i = next
      continue
    }
    if (arg === "--out-dir") {
      const [value, next] = takeValue(argv, i, "--out-dir")
      parsed.outDir = value
      i = next
      continue
    }
    if (arg === "--version") {
      const [value, next] = takeValue(argv, i, "--version")
      parsed.version = value
      i = next
      continue
    }
    if (arg === "--binary") {
      const [value, next] = takeValue(argv, i, "--binary")
      parsed.binary = value
      i = next
      continue
    }
    if (arg === "--codesign") {
      const [value, next] = takeValue(argv, i, "--codesign")
      parsed.codesign = value
      i = next
      continue
    }
    throw new PackageError(`Unknown flag ${arg}. Try --help.`, EXIT.usage)
  }

  return parsed
}

export const hostArch = (arch: string): Arch => (arch === "x64" || arch === "x86_64" ? "x64" : "arm64")

export const resolveArgs = (
  parsed: PackageArgs,
  host: HostInfo,
  defaults: { version: string; outDir: string; codesignEnv?: string },
): ResolvedPackage => {
  if (host.platform === "win32") {
    throw new PackageError("Muse does not support Windows.", EXIT.windows)
  }

  const arch = parsed.arch ?? (host.platform === "darwin" ? hostArch(host.arch) : "arm64")
  const stub = parsed.stub
  let format: Format
  if (stub) {
    if (parsed.format === "dmg") {
      throw new PackageError("--stub is layout-only and never writes a .dmg.", EXIT.usage)
    }
    format = "app"
  } else if (parsed.format) {
    format = parsed.format
  } else if (host.platform === "darwin") {
    format = "dmg"
  } else {
    throw new PackageError(
      `This host is ${host.platform}, not macOS. Refusing to invent a Mac disk image.\n` +
        `Run this on a Mac, or let the macos-dmg GitHub Actions job build the real .dmg.\n` +
        `Layout tests: bun run package:macos -- --stub --out-dir <dir>`,
      EXIT.notMacos,
    )
  }

  if (format === "dmg" && host.platform !== "darwin") {
    throw new PackageError(
      `Refusing to write a fake .dmg on ${host.platform}. hdiutil exists only on macOS.\n` +
        `Use a Mac or the macos-dmg CI job. --stub is for .app layout tests only.`,
      EXIT.notMacos,
    )
  }

  return {
    help: parsed.help,
    dryRun: parsed.dryRun,
    stub,
    skipCompile: parsed.skipCompile || stub,
    skipNative: parsed.skipNative || stub,
    fetchYtDlp: parsed.fetchYtDlp && !stub,
    format,
    arch,
    outDir: parsed.outDir ?? defaults.outDir,
    version: parsed.version ?? defaults.version,
    binary: parsed.binary,
    codesign: parsed.codesign ?? defaults.codesignEnv ?? null,
  }
}
