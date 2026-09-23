import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { BUNDLE_ID, CATEGORY, COPYRIGHT, EXECUTABLE_NAME, MIN_SYSTEM_VERSION, PRODUCT_NAME } from "./config.ts"
import { EXIT, PackageError } from "./errors.ts"

export type NativeCopy = {
  destName: string
  source: string
}

export type AssembleInput = {
  appPath: string
  binary: string
  version: string
  natives?: NativeCopy[]
  extraBinaries?: NativeCopy[]
}

const xmlEscape = (value: string): string =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

export const infoPlist = (version: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>${xmlEscape(PRODUCT_NAME)}</string>
  <key>CFBundleExecutable</key>
  <string>${xmlEscape(EXECUTABLE_NAME)}</string>
  <key>CFBundleIdentifier</key>
  <string>${xmlEscape(BUNDLE_ID)}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>${xmlEscape(PRODUCT_NAME)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${xmlEscape(version)}</string>
  <key>CFBundleVersion</key>
  <string>${xmlEscape(version)}</string>
  <key>LSApplicationCategoryType</key>
  <string>${xmlEscape(CATEGORY)}</string>
  <key>LSMinimumSystemVersion</key>
  <string>${xmlEscape(MIN_SYSTEM_VERSION)}</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSHumanReadableCopyright</key>
  <string>${xmlEscape(COPYRIGHT)}</string>
</dict>
</plist>
`

export const appBundlePaths = (appPath: string) => {
  const contents = join(appPath, "Contents")
  return {
    contents,
    macos: join(contents, "MacOS"),
    resources: join(contents, "Resources"),
    native: join(contents, "Resources", "native"),
    bin: join(contents, "Resources", "bin"),
    executable: join(contents, "MacOS", EXECUTABLE_NAME),
    infoPlist: join(contents, "Info.plist"),
    pkgInfo: join(contents, "PkgInfo"),
  }
}

export const assembleApp = (input: AssembleInput): ReturnType<typeof appBundlePaths> => {
  if (!existsSync(input.binary)) {
    throw new PackageError(`Executable not found: ${input.binary}`, EXIT.missing)
  }
  const paths = appBundlePaths(input.appPath)
  mkdirSync(paths.macos, { recursive: true })
  mkdirSync(paths.native, { recursive: true })
  mkdirSync(paths.bin, { recursive: true })
  writeFileSync(paths.infoPlist, infoPlist(input.version))
  writeFileSync(paths.pkgInfo, "APPLMUSE")
  copyFileSync(input.binary, paths.executable)
  chmodSync(paths.executable, 0o755)
  for (const native of input.natives ?? []) {
    copyFileSync(native.source, join(paths.native, native.destName))
  }
  for (const extra of input.extraBinaries ?? []) {
    const dest = join(paths.bin, extra.destName)
    copyFileSync(extra.source, dest)
    chmodSync(dest, 0o755)
  }
  return paths
}

export const assertNoAutoUpdate = (plist: string): void => {
  if (plist.includes("SUFeedURL") || plist.includes("SUEnableAutomaticChecks") || plist.includes("Sparkle")) {
    throw new PackageError("Info.plist must not enable auto-update.", EXIT.fail)
  }
}

export const verifyAppBundle = (appPath: string): void => {
  const paths = appBundlePaths(appPath)
  const required = [paths.infoPlist, paths.pkgInfo, paths.executable]
  for (const file of required) {
    if (!existsSync(file)) {
      throw new PackageError(`Incomplete .app: missing ${file}`, EXIT.missing)
    }
  }
  assertNoAutoUpdate(readFileSync(paths.infoPlist, "utf8"))
}
