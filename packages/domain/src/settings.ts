import { existsSync } from "node:fs"
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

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

export const defaultQueuePath = (settingsPath = defaultSettingsPath()): string =>
  join(dirname(settingsPath), "queue.json")

export const emptySettings = (): AppSettings => ({
  filenamePattern: DEFAULT_FILENAME_PATTERN,
})

export class SettingsCorrupt extends Error {
  readonly name = "SettingsCorrupt"
  readonly path: string

  constructor(path: string, cause?: unknown) {
    super(`Settings file is corrupt: ${path}`)
    this.path = path
    if (cause instanceof Error) this.cause = cause
  }
}

export type SettingsLoad = {
  settings: AppSettings
  warning?: string
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value != null && !Array.isArray(value)

const parseSettings = (raw: string): AppSettings => {
  const parsed: unknown = JSON.parse(raw)
  if (!isObject(parsed)) throw new SyntaxError("settings is not an object")
  return { ...emptySettings(), ...(parsed as AppSettings) }
}

const persistableSettings = (settings: AppSettings): AppSettings => {
  const { queue: _queue, ...rest } = settings
  return rest
}

export const writeJsonAtomic = async (path: string, value: unknown): Promise<void> => {
  assertSupportedPlatform()
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  const bak = `${path}.bak`
  const payload = `${JSON.stringify(value, null, 2)}\n`
  await writeFile(tmp, payload, "utf8")
  if (existsSync(path)) {
    let valid = false
    try {
      JSON.parse(await readFile(path, "utf8"))
      valid = true
    } catch {
      valid = false
    }
    if (valid) {
      await copyFile(path, bak)
    } else {
      const dest = existsSync(bak) ? `${path}.corrupt` : bak
      await rename(path, dest)
    }
  }
  await rename(tmp, path)
}

type WriteJob = {
  resolve: () => void
  reject: (error: unknown) => void
}

const createWriter = () => {
  let timer: ReturnType<typeof setTimeout> | null = null
  let chain = Promise.resolve()
  let pending: WriteJob[] = []
  const latest = new Map<string, unknown>()

  const debounceMs = () => {
    const parsed = Number.parseInt(process.env.MUSE_SETTINGS_DEBOUNCE ?? "40", 10)
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 40
  }

  const run = () => {
    timer = null
    const jobs = pending
    pending = []
    const batch = [...latest.entries()]
    latest.clear()
    if (batch.length === 0) {
      for (const job of jobs) job.resolve()
      return
    }
    chain = chain
      .catch(() => undefined)
      .then(async () => {
        for (const [path, value] of batch) await writeJsonAtomic(path, value)
        for (const job of jobs) job.resolve()
      })
      .catch((error: unknown) => {
        for (const job of jobs) job.reject(error)
      })
  }

  return {
    schedule(path: string, value: unknown): Promise<void> {
      latest.set(path, value)
      return new Promise<void>((resolve, reject) => {
        pending.push({ resolve, reject })
        if (timer) clearTimeout(timer)
        const wait = debounceMs()
        if (wait === 0) run()
        else timer = setTimeout(run, wait)
      })
    },
    flush(): Promise<void> {
      if (timer) {
        clearTimeout(timer)
        run()
      }
      return chain
    },
  }
}

const settingsWriter = createWriter()
const queueWriter = createWriter()

export const readAppSettings = async (path = defaultSettingsPath()): Promise<SettingsLoad> => {
  try {
    const raw = await readFile(path, "utf8")
    try {
      return { settings: parseSettings(raw) }
    } catch (cause) {
      try {
        const bakRaw = await readFile(`${path}.bak`, "utf8")
        return {
          settings: parseSettings(bakRaw),
          warning: `Settings file was corrupt; restored from backup: ${path}`,
        }
      } catch {
        throw new SettingsCorrupt(path, cause)
      }
    }
  } catch (error) {
    if (error instanceof SettingsCorrupt) throw error
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { settings: emptySettings() }
    throw error
  }
}

export const loadAppSettings = async (path = defaultSettingsPath()): Promise<AppSettings> =>
  (await readAppSettings(path)).settings

export const saveAppSettings = async (
  settings: AppSettings,
  path = defaultSettingsPath(),
): Promise<void> => settingsWriter.schedule(path, persistableSettings(settings))

export const loadPlayQueue = async (
  path = defaultQueuePath(),
): Promise<AppSettings["queue"]> => {
  try {
    const raw = await readFile(path, "utf8")
    const parsed: unknown = JSON.parse(raw)
    if (!isObject(parsed)) return null
    return parsed as AppSettings["queue"]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    return null
  }
}

export const savePlayQueue = async (
  queue: NonNullable<AppSettings["queue"]>,
  path = defaultQueuePath(),
): Promise<void> => queueWriter.schedule(path, queue)

export const flushAppSettings = async (): Promise<void> => {
  await settingsWriter.flush()
  await queueWriter.flush()
}
