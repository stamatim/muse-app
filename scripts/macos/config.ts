export const PRODUCT_NAME = "Muse"
export const EXECUTABLE_NAME = "Muse"
export const BUNDLE_ID = "app.stamatim.muse"
export const COPYRIGHT = "Private build. Not for redistribution."
export const MIN_SYSTEM_VERSION = "13.0"
export const CATEGORY = "public.app-category.music"

export const YT_DLP_MACOS_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"

export const DMG_README = `Muse — private Mac build

1. Drag Muse to Applications.
2. If macOS blocks it the first time: right-click Muse → Open.
3. Point Muse at your vault folder. Drop files into inbox, or paste a yt-dlp URL.

This build does not auto-update. It is not on Homebrew. Windows is not supported.
`

export type Arch = "arm64" | "x64"

export const bunCompileTarget = (arch: Arch): "bun-darwin-arm64" | "bun-darwin-x64" =>
  arch === "x64" ? "bun-darwin-x64" : "bun-darwin-arm64"

export const napiDarwinSuffix = (arch: Arch): string =>
  arch === "x64" ? "darwin-x64" : "darwin-arm64"

export const gpuixDarwinPackage = (arch: Arch): string =>
  arch === "x64" ? "@gpuix/native-darwin-x64" : "@gpuix/native-darwin-arm64"
