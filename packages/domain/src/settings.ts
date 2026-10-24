import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { mkdir, readFile, writeFile } from "node:fs/promises"

import { WindowsUnsupported } from "./errors.ts"
import { DEFAULT_FILENAME_PATTERN, type AppSettings } from "./types.ts"

export const assertSupportedPlatform = (): void => {
  if (process.platform === "win32") {
    throw new WindowsUnsupported()
  }
}

export const defaultSettingsPath = (): string => {
  assertSupportedPlatform()
  /** Point a dev or test run at a throwaway vault without touching the real settings. */
  if (process.env.MUSE_SETTINGS_PATH) return process.env.MUSE_SETTINGS_PATH
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "Muse", "settings.json")
  }
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")
  return join(base, "muse", "settings.json")
}

export const emptySettings = (): AppSettings => ({
  filenamePattern: DEFAULT_FILENAME_PATTERN,
})

export const loadAppSettings = async (path = defaultSettingsPath()): Promise<AppSettings> => {
  try {
    const raw = await readFile(path, "utf8")
    const parsed = JSON.parse(raw) as AppSettings
    return { ...emptySettings(), ...parsed }
  } catch {
    return emptySettings()
  }
}

export const saveAppSettings = async (
  settings: AppSettings,
  path = defaultSettingsPath(),
): Promise<void> => {
  assertSupportedPlatform()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(settings, null, 2)}\n`, "utf8")
}
