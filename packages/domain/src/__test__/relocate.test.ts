import { existsSync, linkSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "@effect/vitest"

import { finishMove, relocateFile, type RelocateIo } from "../relocate.ts"

describe("relocateFile", () => {
  test("rename move on the same volume", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-move-"))
    const from = join(dir, "a.wav")
    const to = join(dir, "b.wav")
    writeFileSync(from, "audio-bytes")
    await relocateFile(from, to)
    expect(existsSync(from)).toBe(false)
    expect(readFileSync(to, "utf8")).toBe("audio-bytes")
  })

  test("never replaces a file that is already there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-move-"))
    const [from, to] = [join(dir, "a.wav"), join(dir, "b.wav")]
    writeFileSync(from, "new")
    writeFileSync(to, "already here")
    await expect(relocateFile(from, to)).rejects.toThrow("b.wav already exists.")
    expect(readFileSync(from, "utf8")).toBe("new")
    expect(readFileSync(to, "utf8")).toBe("already here")
  })

  test("changes only the case of a name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-move-"))
    writeFileSync(join(dir, "track.wav"), "audio")
    await relocateFile(join(dir, "track.wav"), join(dir, "Track.wav"))
    expect(readdirSync(dir)).toEqual(["Track.wav"])
    expect(readFileSync(join(dir, "Track.wav"), "utf8")).toBe("audio")
  })

  /** A disk held in memory, where some pairs of folders are on different volumes. */
  const disk = (files: Record<string, string>, options: { links?: boolean; fail?: keyof RelocateIo } = {}) => {
    const events: string[] = []
    const fail = (code: string) => Object.assign(new Error(code), { code })
    const volume = (path: string) => path.split("/")[1]
    const step = (name: keyof RelocateIo, ...paths: string[]) => {
      events.push([name, ...paths].join(" "))
      if (options.fail === name) throw fail("EIO")
    }
    const io: RelocateIo = {
      mkdir: async () => undefined,
      link: async (from, to) => {
        step("link", from, to)
        if (volume(from) !== volume(to)) throw fail("EXDEV")
        if (options.links === false) throw fail("ENOTSUP")
        if (to in files) throw fail("EEXIST")
        files[to] = files[from]!
      },
      rename: async (from, to) => {
        step("rename", from, to)
        files[to] = files[from]!
        delete files[from]
      },
      copyFile: async (from, to) => {
        step("copyFile", from, to)
        files[to] = files[from]!
      },
      sync: async (path) => step("sync", path),
      exists: async (path) => path in files,
      isSameEntry: async (a, b) => a === b,
      rm: async (path) => {
        step("rm", path)
        delete files[path]
      },
    }
    return { io, files, events }
  }

  test("across volumes, the copy is on the disk before the original goes", async () => {
    const { io, files, events } = disk({ "/src/a.wav": "audio" })
    await relocateFile("/src/a.wav", "/dst/a.wav", io)
    expect(files).toEqual({ "/dst/a.wav": "audio" })
    const at = (start: string) => events.findIndex((event) => event.startsWith(start))
    expect(at("copyFile /src/a.wav")).toBeGreaterThan(-1)
    expect(at("sync /dst/a.wav")).toBeGreaterThan(at("copyFile"))
    expect(at("rm /src/a.wav")).toBeGreaterThan(at("sync"))
    expect(events.at(-1)).toBe("rm /src/a.wav")
  })

  test.each([true, false])("across volumes, never replaces a file (hard links: %s)", async (links) => {
    const { io, files } = disk({ "/src/a.wav": "new", "/dst/a.wav": "already here" }, { links })
    await expect(relocateFile("/src/a.wav", "/dst/a.wav", io)).rejects.toThrow("already exists")
    expect(files).toEqual({ "/src/a.wav": "new", "/dst/a.wav": "already here" })
  })

  test("without hard links it still moves, and still never replaces", async () => {
    const free = disk({ "/v/a.wav": "audio" }, { links: false })
    await relocateFile("/v/a.wav", "/v/b.wav", free.io)
    expect(free.files).toEqual({ "/v/b.wav": "audio" })
    const full = disk({ "/v/a.wav": "new", "/v/b.wav": "already here" }, { links: false })
    await expect(relocateFile("/v/a.wav", "/v/b.wav", full.io)).rejects.toThrow("already exists")
    expect(full.files).toEqual({ "/v/a.wav": "new", "/v/b.wav": "already here" })
  })

  test.each(["copyFile", "sync"] as const)("across volumes, a failed %s leaves only the original", async (fail) => {
    const { io, files } = disk({ "/src/a.wav": "audio" }, { fail })
    await expect(relocateFile("/src/a.wav", "/dst/a.wav", io)).rejects.toThrow("EIO")
    expect(files).toEqual({ "/src/a.wav": "audio" })
  })
})

describe("finishMove", () => {
  const folder = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "muse-finish-"))
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const finish = () => finishMove(join(dir, "from.wav"), join(dir, "to.wav"))
    return { dir, finish, left: () => readdirSync(dir).sort() }
  }

  test("a move that never began", async () => {
    const { finish, left } = folder({ "from.wav": "audio" })
    expect(await finish()).toBe(false)
    expect(left()).toEqual(["from.wav"])
  })

  test("a move that finished", async () => {
    const { finish, left } = folder({ "to.wav": "audio" })
    expect(await finish()).toBe(true)
    expect(left()).toEqual(["to.wav"])
  })

  test("cut off with both names on one file: the old name goes", async () => {
    const { dir, finish, left } = folder({ "from.wav": "audio" })
    linkSync(join(dir, "from.wav"), join(dir, "to.wav"))
    expect(await finish()).toBe(true)
    expect(left()).toEqual(["to.wav"])
    expect(readFileSync(join(dir, "to.wav"), "utf8")).toBe("audio")
  })

  test("cut off across volumes after the copy: both stay", async () => {
    const { finish, left } = folder({ "from.wav": "audio", "to.wav": "audio" })
    expect(await finish()).toBe(true)
    expect(left()).toEqual(["from.wav", "to.wav"])
  })

  test("cut off across volumes during the copy: the half-made copy goes", async () => {
    const { finish, left } = folder({ "from.wav": "audio", "to.wav.12.345.muse-partial": "au", "to.wav.txt": "mine" })
    expect(await finish()).toBe(false)
    expect(left()).toEqual(["from.wav", "to.wav.txt"])
  })

  test("a half-made copy is kept when it is all there is", async () => {
    const { finish, left } = folder({ "to.wav.12.345.muse-partial": "au" })
    expect(await finish()).toBe(false)
    expect(left()).toEqual(["to.wav.12.345.muse-partial"])
  })

  test("someone else’s file with the new name", async () => {
    const { finish, left } = folder({ "from.wav": "audio", "to.wav": "other" })
    expect(await finish()).toBe(false)
    expect(left()).toEqual(["from.wav", "to.wav"])
  })

  test("two folders that are really one", async () => {
    const { dir } = folder({ "a.wav": "audio" })
    symlinkSync(dir, `${dir}-link`)
    expect(await finishMove(join(dir, "a.wav"), join(`${dir}-link`, "a.wav"))).toBe(false)
    expect(readdirSync(dir)).toEqual(["a.wav"])
  })
})
