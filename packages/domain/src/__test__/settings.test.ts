import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "@effect/vitest"

import {
  flushAppSettings,
  loadAppSettings,
  loadPlayQueue,
  readAppSettings,
  saveAppSettings,
  savePlayQueue,
  SettingsCorrupt,
  writeJsonAtomic,
} from "../settings.ts"

const sandbox = () => mkdtempSync(join(tmpdir(), "muse-settings-"))

describe("app settings", () => {
  const previousDebounce = process.env.MUSE_SETTINGS_DEBOUNCE

  beforeEach(() => {
    process.env.MUSE_SETTINGS_DEBOUNCE = "0"
  })

  afterEach(() => {
    if (previousDebounce == null) delete process.env.MUSE_SETTINGS_DEBOUNCE
    else process.env.MUSE_SETTINGS_DEBOUNCE = previousDebounce
  })

  test("save then load round-trips paths, volume, and mute", async () => {
    const path = join(sandbox(), "settings.json")
    const next = {
      vaultPath: "/music/muse",
      djLibraryPath: "/music/dj",
      filenamePattern: "{artist} - {title}",
      volume: 0.4,
      muted: true,
      playbackSpeed: 1.25,
      keyNotation: "musical" as const,
    }
    await saveAppSettings(next, path)
    await flushAppSettings()
    expect(await loadAppSettings(path)).toMatchObject(next)
  })

  test("writes are atomic: temp is gone and a bak holds the previous good file", async () => {
    const path = join(sandbox(), "settings.json")
    await writeJsonAtomic(path, { vaultPath: "/one" })
    expect(existsSync(`${path}.tmp`)).toBe(false)
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ vaultPath: "/one" })
    await writeJsonAtomic(path, { vaultPath: "/two" })
    expect(existsSync(`${path}.tmp`)).toBe(false)
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ vaultPath: "/two" })
    expect(JSON.parse(readFileSync(`${path}.bak`, "utf8"))).toEqual({ vaultPath: "/one" })
  })

  test("a corrupt settings file is not treated as empty defaults", async () => {
    const path = join(sandbox(), "settings.json")
    writeFileSync(path, "{not json")
    await expect(loadAppSettings(path)).rejects.toBeInstanceOf(SettingsCorrupt)
    expect(readFileSync(path, "utf8")).toBe("{not json")
  })

  test("corrupt settings restore from bak and keep the broken file", async () => {
    const path = join(sandbox(), "settings.json")
    writeFileSync(path, "{broken")
    writeFileSync(`${path}.bak`, `${JSON.stringify({ vaultPath: "/from-bak", volume: 0.8 }, null, 2)}\n`)
    const loaded = await readAppSettings(path)
    expect(loaded.settings.vaultPath).toBe("/from-bak")
    expect(loaded.settings.volume).toBe(0.8)
    expect(loaded.warning).toContain("corrupt")
    expect(readFileSync(path, "utf8")).toBe("{broken")
  })

  test("saving over a corrupt file keeps the garbage in bak and writes the new file", async () => {
    const path = join(sandbox(), "settings.json")
    writeFileSync(path, "{broken")
    await writeJsonAtomic(path, { vaultPath: "/recovered" })
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ vaultPath: "/recovered" })
    expect(readFileSync(`${path}.bak`, "utf8")).toBe("{broken")
  })

  test("the play queue lives in its own file, not settings.json", async () => {
    const dir = sandbox()
    const settingsPath = join(dir, "settings.json")
    const queuePath = join(dir, "queue.json")
    await saveAppSettings(
      {
        vaultPath: "/vault",
        queue: { current: "/should-not-persist", next: ["/a"] },
      },
      settingsPath,
    )
    await savePlayQueue({ current: "/now", next: ["/b", "/c"], shuffle: true }, queuePath)
    await flushAppSettings()
    const raw = JSON.parse(readFileSync(settingsPath, "utf8")) as { queue?: unknown; vaultPath?: string }
    expect(raw.vaultPath).toBe("/vault")
    expect(raw.queue).toBeUndefined()
    expect(await loadPlayQueue(queuePath)).toEqual({ current: "/now", next: ["/b", "/c"], shuffle: true })
  })
})
