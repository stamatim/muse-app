import { chmodSync, existsSync } from "node:fs"
import { join } from "node:path"

import { EXIT, PackageError } from "./errors.ts"

const run = async (argv: string[]): Promise<void> => {
  const proc = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit" })
  const code = await proc.exited
  if (code !== 0) {
    throw new PackageError(`${argv.join(" ")} exited ${code}`, EXIT.fail)
  }
}

export const signApp = async (opts: {
  appPath: string
  identity: string
  entitlementsPath: string
}): Promise<void> => {
  if (process.platform !== "darwin") {
    throw new PackageError("codesign only runs on macOS.", EXIT.notMacos)
  }
  if (!existsSync(opts.appPath)) {
    throw new PackageError(`App bundle not found: ${opts.appPath}`, EXIT.missing)
  }
  if (!existsSync(opts.entitlementsPath)) {
    throw new PackageError(`Entitlements not found: ${opts.entitlementsPath}`, EXIT.missing)
  }

  const nativeDir = join(opts.appPath, "Contents/Resources/native")
  const binDir = join(opts.appPath, "Contents/Resources/bin")
  const glob = (dir: string) => {
    if (!existsSync(dir)) return []
    return Array.from(new Bun.Glob("*").scanSync({ cwd: dir })).map((name) => join(dir, name))
  }

  const inner = [...glob(nativeDir), ...glob(binDir), join(opts.appPath, "Contents/MacOS/Muse")]
  for (const path of inner) {
    if (!existsSync(path)) continue
    chmodSync(path, 0o755)
    await run([
      "codesign",
      "--force",
      "--options",
      "runtime",
      "--entitlements",
      opts.entitlementsPath,
      "--sign",
      opts.identity,
      path,
    ])
  }
  await run([
    "codesign",
    "--force",
    "--options",
    "runtime",
    "--entitlements",
    opts.entitlementsPath,
    "--sign",
    opts.identity,
    opts.appPath,
  ])
}
