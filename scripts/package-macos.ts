import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { helpText, parseArgs, resolveArgs, type ResolvedPackage } from "./macos/args.ts"
import { assembleApp, verifyAppBundle } from "./macos/bundle.ts"
import { bunCompileTarget, DMG_README, gpuixDarwinPackage, PRODUCT_NAME, YT_DLP_MACOS_URL } from "./macos/config.ts"
import { createDmg, dmgFileName } from "./macos/dmg.ts"
import { EXIT, PackageError } from "./macos/errors.ts"
import { locatePackagedNatives, type LocatedNative } from "./macos/native.ts"
import { signApp } from "./macos/sign.ts"

const repoRoot = join(import.meta.dir, "..")
const desktopPkg = join(repoRoot, "apps/desktop/package.json")

const readDesktopVersion = async (): Promise<string> => {
  const raw = await Bun.file(desktopPkg).json()
  return String(raw.version ?? "0.1.0")
}

const run = async (argv: string[], cwd = repoRoot): Promise<void> => {
  const proc = Bun.spawn(argv, { cwd, stdout: "inherit", stderr: "inherit" })
  const code = await proc.exited
  if (code !== 0) {
    throw new PackageError(`${argv.join(" ")} exited ${code}`, EXIT.fail)
  }
}

const planLines = (resolved: ResolvedPackage, appPath: string, dmgPath: string): string[] => [
  `host: ${process.platform} ${process.arch}`,
  `format: ${resolved.format}`,
  `arch: ${resolved.arch}`,
  `version: ${resolved.version}`,
  `out: ${resolved.outDir}`,
  `app: ${appPath}`,
  resolved.format === "dmg" ? `dmg: ${dmgPath}` : "dmg: skip",
  `stub: ${resolved.stub}`,
  `compile: ${resolved.skipCompile ? "skip" : `bun build --compile --target ${bunCompileTarget(resolved.arch)}`}`,
  `native: ${resolved.skipNative ? "skip" : "bun run native:build:release"}`,
  `codesign: ${resolved.codesign ?? "skip (unsigned private build)"}`,
  `yt-dlp: ${resolved.fetchYtDlp ? YT_DLP_MACOS_URL : "skip"}`,
  "auto-update: none",
  "homebrew: none",
  "windows: unsupported",
]

const compileDesktop = async (outfile: string, arch: ResolvedPackage["arch"]): Promise<void> => {
  mkdirSync(dirname(outfile), { recursive: true })
  await run([
    "bun",
    "build",
    "--compile",
    "--minify",
    "--sourcemap",
    `--target=${bunCompileTarget(arch)}`,
    "--outfile",
    outfile,
    join(repoRoot, "apps/desktop/boot.ts"),
  ])
  if (!existsSync(outfile)) {
    throw new PackageError(`bun --compile did not write ${outfile}`, EXIT.fail)
  }
  chmodSync(outfile, 0o755)
}

const fetchYtDlp = async (dest: string): Promise<void> => {
  mkdirSync(dirname(dest), { recursive: true })
  const response = await fetch(YT_DLP_MACOS_URL, { redirect: "follow" })
  if (!response.ok) {
    throw new PackageError(`yt-dlp download failed: HTTP ${response.status}`, EXIT.missing)
  }
  await Bun.write(dest, response)
  chmodSync(dest, 0o755)
}

const locateNatives = async (arch: ResolvedPackage["arch"]): Promise<LocatedNative[]> => {
  try {
    return locatePackagedNatives(repoRoot, arch)
  } catch (cause) {
    if (process.platform !== "darwin" || !(cause instanceof PackageError)) throw cause
    const pkg = `${gpuixDarwinPackage(arch)}@0.8.0`
    console.error(`${cause.message}\nInstalling ${pkg} into this checkout.`)
    await run(["bun", "install", pkg])
    return locatePackagedNatives(repoRoot, arch)
  }
}

const stubBinary = (outDir: string): string => {
  const path = join(outDir, "stub-muse-binary")
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path, "#!/bin/sh\necho 'Muse stub — not a Mac build'\n")
  chmodSync(path, 0o755)
  return path
}

const packageMuse = async (argv: string[]): Promise<number> => {
  if (process.platform === "win32") {
    throw new PackageError("Muse does not support Windows.", EXIT.windows)
  }

  const parsed = parseArgs(argv)
  if (parsed.help) {
    console.log(helpText())
    return EXIT.ok
  }

  const version = await readDesktopVersion()
  const resolved = resolveArgs(parsed, { platform: process.platform, arch: process.arch }, {
    version,
    outDir: join(repoRoot, "dist/macos"),
    codesignEnv: process.env.MUSE_CODESIGN_IDENTITY,
  })

  const appPath = join(resolved.outDir, `${PRODUCT_NAME}.app`)
  const dmgPath = join(resolved.outDir, dmgFileName(resolved.version, resolved.arch))
  const compiledBinary = join(resolved.outDir, "Muse.bin")

  for (const line of planLines(resolved, appPath, dmgPath)) {
    console.error(line)
  }

  if (resolved.dryRun) {
    return EXIT.ok
  }

  mkdirSync(resolved.outDir, { recursive: true })

  if (!resolved.skipNative) {
    await run(["bun", "run", "native:build:release"])
  }

  let binary = resolved.binary
  if (!binary) {
    if (resolved.stub) {
      binary = stubBinary(resolved.outDir)
    } else if (resolved.skipCompile) {
      binary = compiledBinary
    } else {
      await compileDesktop(compiledBinary, resolved.arch)
      binary = compiledBinary
    }
  }

  let natives: LocatedNative[] = []
  if (!resolved.stub) {
    natives = await locateNatives(resolved.arch)
    for (const native of natives) {
      console.error(`native copy: ${native.destName} <- ${native.source}`)
    }
  }

  const extraBinaries: LocatedNative[] = []
  if (resolved.fetchYtDlp) {
    const ytPath = join(resolved.outDir, "yt-dlp")
    await fetchYtDlp(ytPath)
    extraBinaries.push({ destName: "yt-dlp", source: ytPath })
  }

  assembleApp({
    appPath,
    binary,
    version: resolved.version,
    natives,
    extraBinaries,
  })
  verifyAppBundle(appPath)

  if (resolved.codesign && !resolved.stub) {
    await signApp({
      appPath,
      identity: resolved.codesign,
      entitlementsPath: join(import.meta.dir, "macos/entitlements.plist"),
    })
  }

  if (resolved.format === "dmg") {
    await createDmg({ appPath, dmgPath, readme: DMG_README })
    console.log(dmgPath)
  } else {
    console.log(appPath)
  }
  return EXIT.ok
}

const main = async () => {
  try {
    const code = await packageMuse(process.argv.slice(2))
    process.exit(code)
  } catch (cause) {
    if (cause instanceof PackageError) {
      console.error(cause.message)
      process.exit(cause.exitCode)
    }
    console.error(cause instanceof Error ? cause.stack ?? cause.message : String(cause))
    process.exit(EXIT.fail)
  }
}

if (import.meta.main) {
  await main()
}

export { helpText, packageMuse, parseArgs, resolveArgs }
