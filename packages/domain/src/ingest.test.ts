import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { describe, expect, test } from "bun:test"

import { bundledResource, findYtDlp } from "./ingest.ts"

describe("findYtDlp", () => {
  test("uses MUSE_YT_DLP when the file exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-ytdlp-"))
    const binary = join(dir, "yt-dlp")
    writeFileSync(binary, "#!/bin/sh\n")
    chmodSync(binary, 0o755)
    expect(findYtDlp({ env: { MUSE_YT_DLP: binary }, which: () => null })).toBe(binary)
    rmSync(dir, { recursive: true, force: true })
  })

  test("uses bundled Resources/bin in a standalone tree", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-app-"))
    const execPath = join(root, "Contents", "MacOS", "Muse")
    const bundled = bundledResource("bin", "yt-dlp", execPath)
    mkdirSync(dirname(bundled), { recursive: true })
    writeFileSync(bundled, "#!/bin/sh\n")
    chmodSync(bundled, 0o755)
    expect(
      findYtDlp({
        env: {},
        execPath,
        standalone: true,
        which: () => null,
      }),
    ).toBe(bundled)
    rmSync(root, { recursive: true, force: true })
  })

  test("returns null when missing", () => {
    expect(findYtDlp({ env: {}, standalone: false, which: () => null })).toBeNull()
  })
})
