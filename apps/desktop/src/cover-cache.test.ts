import { writeFileSync } from "node:fs"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import {
  CoverStore,
  findSidecarCover,
  materializeEmbeddedCover,
  sidecarCandidates,
} from "./cover-cache.ts"

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

describe("cover cache", () => {
  test("looks next to the file and in the folder for common sidecar names", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-cover-"))
    const audio = join(dir, "track.wav")
    const candidates = sidecarCandidates(audio)
    expect(candidates).toContain(join(dir, "track.jpg"))
    expect(candidates).toContain(join(dir, "cover.jpg"))
    expect(candidates).toContain(join(dir, "folder.png"))
    expect(findSidecarCover(audio)).toBeNull()
    writeFileSync(join(dir, "cover.jpg"), PNG_1x1)
    expect(findSidecarCover(audio)).toBe(join(dir, "cover.jpg"))
  })

  test("writes embedded bytes to a real file gpuix can load", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-cover-cache-"))
    const dest = materializeEmbeddedCover(
      "/vault/inbox/a.wav",
      { mime: "image/png", bytes: PNG_1x1 },
      dir,
    )
    expect(dest.endsWith(".png")).toBe(true)
    expect(dest.startsWith(dir)).toBe(true)
    const again = materializeEmbeddedCover(
      "/vault/inbox/a.wav",
      { mime: "image/png", bytes: PNG_1x1 },
      dir,
    )
    expect(again).toBe(dest)
  })

  test("store loads lazily and caches misses", async () => {
    const seen: string[] = []
    const store = new CoverStore((path) => {
      seen.push(path)
      return path.endsWith("a.wav") ? "/tmp/a.png" : null
    }, 2)
    let ticks = 0
    const stop = store.subscribe(() => {
      ticks += 1
    })
    store.ensure(["/a.wav", "/b.wav", "/a.wav"])
    await Bun.sleep(10)
    expect(store.peek("/a.wav")).toBe("/tmp/a.png")
    expect(store.peek("/b.wav")).toBeNull()
    expect(seen).toEqual(["/a.wav", "/b.wav"])
    expect(ticks).toBeGreaterThan(0)
    store.ensure(["/a.wav"])
    await Bun.sleep(5)
    expect(seen).toEqual(["/a.wav", "/b.wav"])
    stop()
  })

  test("evict drops a cached path so the next ensure reloads it", async () => {
    const seen: string[] = []
    const store = new CoverStore((path) => {
      seen.push(path)
      return `${path}.png`
    }, 1)
    store.ensure(["/a.wav"])
    await Bun.sleep(10)
    expect(store.peek("/a.wav")).toBe("/a.wav.png")
    store.evict("/a.wav")
    expect(store.peek("/a.wav")).toBeUndefined()
    store.ensure(["/a.wav"])
    await Bun.sleep(10)
    expect(seen).toEqual(["/a.wav", "/a.wav"])
    expect(store.peek("/a.wav")).toBe("/a.wav.png")
  })
})
