import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"

import { convertWavToAiff, probe, probeAsync, readCover, readRekordbox, readTags, sameWork, writeCover, writeTags } from "./index.js"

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
      isrc: "GBKPL2612345",
      catalogNumber: "WRK-001",
      hasCover: false,
    })
    const tags = readTags(path)
    expect(tags.title).toBe("Night Bus")
    expect(tags.artist).toBe("Dusk")
    expect(tags.remixer).toBe("A Friend")
    expect(tags.label).toBe("Workshop")
    expect(tags.isrc).toBe("GBKPL2612345")
    expect(tags.catalogNumber).toBe("WRK-001")
  })

  test("converts WAV to AIFF with the same identity, then tags it", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-id-"))
    const wav = join(dir, "wip.wav")
    const aiff = join(dir, "wip.aiff")
    writeSineWav(wav, 440)
    convertWavToAiff(wav, aiff)
    writeTags(aiff, { title: "WIP", hasCover: false })
    writeCover(aiff, "image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    expect(probe(aiff).identityHint).toBe(probe(wav).identityHint)
    expect(readTags(aiff).title).toBe("WIP")
    expect(readCover(aiff)?.mime).toBe("image/jpeg")
    expect(() => convertWavToAiff(wav, aiff)).toThrow("already exists")
  })

  test("probeAsync gives the same answer without blocking", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "muse-probe-")), "tone.wav")
    writeSineWav(path, 440)
    let ticked = false
    const pending = probeAsync(path)
    setTimeout(() => (ticked = true), 0)
    expect(await pending).toEqual(probe(path))
    await Bun.sleep(1)
    expect(ticked).toBe(true)
    expect((await probeAsync(join(path, "missing.wav"))).playable).toBe(false)
  })
})

describe("rekordbox", () => {
  const home = () => mkdtempSync(join(tmpdir(), "muse-home-"))

  test("a home without it has no stamp and no files", async () => {
    expect(await readRekordbox(home(), null)).toEqual({ paths: [] })
  })

  test("a database that can't be read is a rejection, not an empty list", async () => {
    const dir = join(home(), "Library/Pioneer/rekordbox")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "master.db"), "not a database")
    expect(readRekordbox(join(dir, "../../.."), null)).rejects.toThrow("can’t be read")
  })
})
