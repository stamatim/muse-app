import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { chooseTrashLocation, encodeTrashPath, trashFile, trashInfoBody } from "./trash.ts"

describe("OS trash", () => {
  test("picks the home trash on the same volume and a volume trash otherwise", () => {
    const linuxHome = chooseTrashLocation("/music/vault/inbox/a.wav", {
      platform: "linux",
      home: "/home/dj",
      xdgDataHome: "/home/dj/.local/share",
      uid: 501,
      sameDevice: () => true,
      mountPoint: () => "/",
    })
    expect(linuxHome.filesDir).toBe("/home/dj/.local/share/Trash/files")
    expect(linuxHome.infoDir).toBe("/home/dj/.local/share/Trash/info")

    const linuxVolume = chooseTrashLocation("/Volumes/USB/a.wav", {
      platform: "linux",
      home: "/home/dj",
      xdgDataHome: "/home/dj/.local/share",
      uid: 501,
      sameDevice: () => false,
      mountPoint: () => "/Volumes/USB",
    })
    expect(linuxVolume.filesDir).toBe("/Volumes/USB/.Trash-501/files")

    const macHome = chooseTrashLocation("/Users/dj/Music/a.wav", {
      platform: "darwin",
      home: "/Users/dj",
      uid: 501,
      sameDevice: () => true,
      mountPoint: () => "/",
    })
    expect(macHome.filesDir).toBe("/Users/dj/.Trash")
    expect(macHome.infoDir).toBeNull()

    const macVolume = chooseTrashLocation("/Volumes/USB/a.wav", {
      platform: "darwin",
      home: "/Users/dj",
      uid: 501,
      sameDevice: () => false,
      mountPoint: () => "/Volumes/USB",
    })
    expect(macVolume.filesDir).toBe("/Volumes/USB/.Trashes/501")
  })

  test("trash info records the original path", () => {
    expect(encodeTrashPath("/music/vault/my track.wav")).toBe("/music/vault/my%20track.wav")
    const body = trashInfoBody("/music/vault/my track.wav", new Date(2026, 9, 2, 4, 40, 0))
    expect(body).toContain("Path=/music/vault/my%20track.wav")
    expect(body).toContain("DeletionDate=2026-10-02T04:40:00")
  })

  test("moves the file into the freedesktop trash and keeps the bytes", async () => {
    const dataHome = mkdtempSync(join(tmpdir(), "muse-trash-"))
    const previous = process.env.XDG_DATA_HOME
    process.env.XDG_DATA_HOME = dataHome
    try {
      const file = join(dataHome, "broken.wav")
      writeFileSync(file, "not audio")
      const trashed = await trashFile(file)
      expect(trashed.startsWith(join(dataHome, "Trash", "files"))).toBe(true)
      expect(readFileSync(trashed, "utf8")).toBe("not audio")
      const info = readFileSync(join(dataHome, "Trash", "info", "broken.wav.trashinfo"), "utf8")
      expect(info).toContain(encodeTrashPath(file))
    } finally {
      if (previous === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = previous
    }
  })
})
