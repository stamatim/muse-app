import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { probe, readTags, sameWork, writeTags } from "./index.js"

const writeSineWav = (path: string, freq: number) => {
  const sampleRate = 44100
  const n = sampleRate
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate)
    data.writeInt16LE(Math.round(sample * 0.4 * 32767), i * 2)
  }
  const header = Buffer.alloc(44)
  header.write("RIFF", 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write("WAVE", 8)
  header.write("fmt ", 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write("data", 36)
  header.writeUInt32LE(data.length, 40)
  writeFileSync(path, Buffer.concat([header, data]))
}

describe("native identity", () => {
  test("same decoded wavs are the same work", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-id-"))
    const a = join(dir, "a.wav")
    const b = join(dir, "b.wav")
    writeSineWav(a, 220)
    writeSineWav(b, 220)
    const pa = probe(a)
    const pb = probe(b)
    expect(pa.playable).toBe(true)
    expect(sameWork(pa, pb)).toBe(true)
  })

  test("different tones are different works", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-id-"))
    const a = join(dir, "a.wav")
    const b = join(dir, "b.wav")
    writeSineWav(a, 220)
    writeSineWav(b, 880)
    expect(sameWork(probe(a), probe(b))).toBe(false)
  })

  test("writes embedded tags", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-id-"))
    const path = join(dir, "tagged.wav")
    writeSineWav(path, 440)
    writeTags(path, {
      title: "Night Bus",
      artist: "Dusk",
      album: "Demos",
      remixer: "A Friend",
      label: "Workshop",
      genres: "minimal, techno",
      hasCover: false,
    })
    const tags = readTags(path)
    expect(tags.title).toBe("Night Bus")
    expect(tags.artist).toBe("Dusk")
    expect(tags.remixer).toBe("A Friend")
    expect(tags.label).toBe("Workshop")
  })
})
