import { mkdirSync, writeFileSync } from "node:fs"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import {
  CoverStore,
  findSidecarCover,
  folderLooksLikeAlbum,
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
    writeFileSync(join(dir, "track.wav"), Buffer.alloc(0))
    writeFileSync(join(dir, "cover.jpg"), PNG_1x1)
    expect(findSidecarCover(audio)).toBe(join(dir, "cover.jpg"))
  })

  test("folder art is only used when the folder looks like an album", () => {
    expect(folderLooksLikeAlbum("/vault/inbox", ["a.wav", "cover.jpg"])).toBe(false)
    expect(folderLooksLikeAlbum("/vault/Night Bus", ["a.wav", "b.wav", "cover.jpg"])).toBe(true)
    expect(
      folderLooksLikeAlbum(
        "/vault/Night Bus",
        Array.from({ length: 40 }, (_, i) => `${i}.wav`),
      ),
    ).toBe(false)

    const root = mkdtempSync(join(tmpdir(), "muse-album-"))
    const inbox = join(root, "inbox")
    mkdirSync(inbox)
    const inboxAudio = join(inbox, "track.wav")
    writeFileSync(inboxAudio, Buffer.alloc(0))
    writeFileSync(join(inbox, "folder.jpg"), PNG_1x1)
    expect(findSidecarCover(inboxAudio)).toBeNull()

    const album = join(root, "Night Bus")
    mkdirSync(album)
    const albumAudio = join(album, "track.wav")
    writeFileSync(albumAudio, Buffer.alloc(0))
    writeFileSync(join(album, "folder.jpg"), PNG_1x1)
    expect(findSidecarCover(albumAudio)).toBe(join(album, "folder.jpg"))
  })

  test("named sidecar next to the file still wins in a dump folder", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-named-"))
    const inbox = join(root, "inbox")
    mkdirSync(inbox)
    const audio = join(inbox, "track.wav")
    writeFileSync(audio, Buffer.alloc(0))
    writeFileSync(join(inbox, "track.jpg"), PNG_1x1)
    writeFileSync(join(inbox, "folder.jpg"), PNG_1x1)
    expect(findSidecarCover(audio)).toBe(join(inbox, "track.jpg"))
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

  test("store loads lazily, batches notifies, and evicts past the bound", async () => {
    const seen: string[] = []
    const store = new CoverStore((path) => {
      seen.push(path)
      return `${path}.png`
    }, 2, 2)
    let ticks = 0
    const stop = store.subscribe(() => {
      ticks += 1
    })
    store.ensure(["/a.wav", "/b.wav", "/a.wav"])
    await Bun.sleep(40)
    expect(store.peek("/a.wav")).toBe("/a.wav.png")
    expect(store.peek("/b.wav")).toBe("/b.wav.png")
    expect(seen).toEqual(["/a.wav", "/b.wav"])
    expect(ticks).toBe(1)

    store.ensure(["/c.wav"])
    await Bun.sleep(40)
    expect(store.peek("/c.wav")).toBe("/c.wav.png")
    expect(store.peek("/a.wav")).toBeUndefined()
    expect(store.peek("/b.wav")).toBe("/b.wav.png")
    expect(seen).toEqual(["/a.wav", "/b.wav", "/c.wav"])
    expect(ticks).toBe(2)

    store.ensure(["/a.wav"])
    await Bun.sleep(40)
    expect(seen).toEqual(["/a.wav", "/b.wav", "/c.wav", "/a.wav"])
    stop()
  })

  test("evict drops a cached path so the next ensure reloads it", async () => {
    const seen: string[] = []
    const store = new CoverStore((path) => {
      seen.push(path)
      return `${path}.png`
    }, 1)
    store.ensure(["/a.wav"])
    await Bun.sleep(40)
    expect(store.peek("/a.wav")).toBe("/a.wav.png")
    store.evict("/a.wav")
    expect(store.peek("/a.wav")).toBeUndefined()
    store.ensure(["/a.wav"])
    await Bun.sleep(40)
    expect(seen).toEqual(["/a.wav", "/a.wav"])
    expect(store.peek("/a.wav")).toBe("/a.wav.png")
  })
})
