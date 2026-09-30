import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { resolveSettings, roomForPath } from "./rooms.ts"

describe("rooms", () => {
  test("creates inbox, collection, and cold storage under the vault", () => {
    const vault = mkdtempSync(join(tmpdir(), "muse-rooms-"))
    const settings = resolveSettings({ vaultPath: vault })
    expect(settings.inboxPath).toBe(join(vault, "inbox"))
    expect(settings.collectionPath).toBe(join(vault, "collection"))
    expect(settings.coldStoragePath).toBe(join(vault, "cold storage"))
    expect(settings.museDir).toBe(join(vault, ".muse"))
  })

  test("infers rooms from path, including a DJ folder outside the vault", () => {
    const vault = "/music/vault"
    const dj = "/usb/rekordbox"
    const settings = resolveSettings({ vaultPath: vault, djLibraryPath: dj })
    expect(roomForPath(settings, join(vault, "inbox", "a.wav"))).toBe("inbox")
    expect(roomForPath(settings, join(vault, "collection", "a.wav"))).toBe("collection")
    expect(roomForPath(settings, join(vault, "cold storage", "a.wav"))).toBe("cold")
    expect(roomForPath(settings, join(dj, "a.wav"))).toBe("dj")
  })
})
