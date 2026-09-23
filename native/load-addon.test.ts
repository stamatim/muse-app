import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

const { addonCandidates, addonSearchDirs, findAddonPath } = require("./load-addon.cjs") as {
  addonCandidates: (name: string, dir: string, platform?: string, arch?: string) => string[]
  addonSearchDirs: (env?: NodeJS.Dict<string>, execPath?: string, standalone?: boolean) => string[]
  findAddonPath: (
    name: string,
    options?: {
      env?: NodeJS.Dict<string>
      execPath?: string
      standalone?: boolean
      platform?: string
      arch?: string
    },
  ) => string | null
}

describe("packaged native loader", () => {
  test("searches MUSE_NATIVE_DIR and Contents/Resources/native", () => {
    const dirs = addonSearchDirs(
      { MUSE_NATIVE_DIR: "/tmp/muse-native" },
      "/tmp/Muse.app/Contents/MacOS/Muse",
      true,
    )
    expect(dirs).toContain("/tmp/muse-native")
    expect(dirs).toContain("/tmp/Muse.app/Contents/Resources/native")
  })

  test("prefers identity.node next to a fake standalone tree", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-load-"))
    const nativeDir = join(root, "Contents", "Resources", "native")
    mkdirSync(nativeDir, { recursive: true })
    const addon = join(nativeDir, "identity.node")
    writeFileSync(addon, "not-a-dylib")
    const found = findAddonPath("identity", {
      env: {},
      execPath: join(root, "Contents", "MacOS", "Muse"),
      standalone: true,
      platform: "darwin",
      arch: "arm64",
    })
    expect(found).toBe(addon)
    rmSync(root, { recursive: true, force: true })
  })

  test("candidate names include platform suffix", () => {
    const names = addonCandidates("player", "/n", "darwin", "arm64")
    expect(names).toContain("/n/player.node")
    expect(names).toContain("/n/player.darwin-arm64.node")
  })
})
