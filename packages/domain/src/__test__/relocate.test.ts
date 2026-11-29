import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "@effect/vitest"

import { relocateFile, type RelocateIo } from "../relocate.ts"

const exdev = (): NodeJS.ErrnoException => Object.assign(new Error("cross-device"), { code: "EXDEV" })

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

  test("cross-device move publishes the destination before removing the source", async () => {
    const events: string[] = []
    const io: RelocateIo = {
      mkdir: async () => undefined,
      rename: async (from, to) => {
        events.push(`rename ${from} -> ${to}`)
        if (from === "/src/a.wav") throw exdev()
      },
      copyFile: async (from, to) => {
        events.push(`copy ${from} -> ${to}`)
      },
      rm: async (path) => {
        events.push(`rm ${path}`)
      },
    }
    await relocateFile("/src/a.wav", "/dst/a.wav", io)
    const destRename = events.findIndex((event) => event.startsWith("rename ") && event.endsWith(" -> /dst/a.wav"))
    const sourceRm = events.findIndex((event) => event === "rm /src/a.wav")
    expect(events.some((event) => event.startsWith("copy /src/a.wav"))).toBe(true)
    expect(destRename).toBeGreaterThan(-1)
    expect(sourceRm).toBeGreaterThan(destRename)
  })

  test("a failed cross-device copy leaves the source in place", async () => {
    const removed: string[] = []
    const io: RelocateIo = {
      mkdir: async () => undefined,
      rename: async (from) => {
        if (from === "/src/a.wav") throw exdev()
        throw new Error("rename failed")
      },
      copyFile: async () => {
        throw new Error("disk full")
      },
      rm: async (path) => {
        removed.push(path)
      },
    }
    await expect(relocateFile("/src/a.wav", "/dst/a.wav", io)).rejects.toThrow("disk full")
    expect(removed).not.toContain("/src/a.wav")
  })
})
