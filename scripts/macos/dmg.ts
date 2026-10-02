import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DMG_README, PRODUCT_NAME } from "./config.ts"
import { EXIT, PackageError } from "./errors.ts"

export const dmgFileName = (version: string, arch: "arm64" | "x64"): string =>
  `${PRODUCT_NAME}-${version}-darwin-${arch}.dmg`

const run = async (argv: string[]): Promise<void> => {
  const proc = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit" })
  const code = await proc.exited
  if (code !== 0) {
    throw new PackageError(`${argv[0]} exited ${code}`, EXIT.missing)
  }
}

export const createDmg = async (opts: {
  appPath: string
  dmgPath: string
  volumeName?: string
  readme?: string
}): Promise<void> => {
  if (process.platform !== "darwin") {
    throw new PackageError(
      `Refusing to write a fake .dmg on ${process.platform}. Real Muse disk images are built with hdiutil on macOS (a Mac or the macos-dmg GitHub Actions job).`,
      EXIT.notMacos,
    )
  }
  if (!existsSync(opts.appPath)) {
    throw new PackageError(`App bundle not found: ${opts.appPath}`, EXIT.missing)
  }

  const staging = join(tmpdir(), `muse-dmg-${process.pid}-${Date.now()}`)
  mkdirSync(staging, { recursive: true })
  try {
    const appName = `${PRODUCT_NAME}.app`
    await run(["cp", "-R", opts.appPath, join(staging, appName)])
    symlinkSync("/Applications", join(staging, "Applications"))
    await Bun.write(join(staging, "Open me first.txt"), opts.readme ?? DMG_README)
    await run([
      "hdiutil",
      "create",
      "-volname",
      opts.volumeName ?? PRODUCT_NAME,
      "-srcfolder",
      staging,
      "-ov",
      "-format",
      "UDZO",
      "-imagekey",
      "zlib-level=9",
      opts.dmgPath,
    ])
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}
