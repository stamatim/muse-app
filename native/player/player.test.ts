import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"

import { NativePlayer } from "./index.js"

const writeSineWav = (path: string, freq: number, seconds = 1) => {
  const sampleRate = 44100
  const n = Math.floor(sampleRate * seconds)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate)
    data.writeInt16LE(Math.round(sample * 0.5 * 32767), i * 2)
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

describe("native player", () => {
  const players: NativePlayer[] = []
  const spawn = () => {
    process.env.MUSE_PLAYER_SILENT = "1"
    const player = new NativePlayer()
    players.push(player)
    return player
  }

  afterEach(() => {
    while (players.length) players.pop()?.shutdown()
  })

  test("loads, consumes, seeks, and builds a spectrum", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 1.2)
    const player = spawn()
    const info = player.load(path)
    expect(info.sampleRate).toBe(44100)
    expect(info.durationSecs).toBeGreaterThan(1)
    player.consume(4410)
    const snap = player.snapshot()
    expect(snap.positionSecs).toBeGreaterThan(0.06)
    expect(snap.positionSecs).toBeLessThan(0.16)
    expect(snap.visualizer.spectrum.some((value) => value > 0.05)).toBe(true)
    player.seek(0.5)
    expect(player.snapshot().positionSecs).toBeGreaterThan(0.4)
    player.play()
    expect(player.snapshot().playing).toBe(true)
    player.pause()
    expect(player.snapshot().playing).toBe(false)
    player.setSpeed(2)
    player.seek(0)
    player.consume(4410)
    const doubled = player.snapshot()
    expect(doubled.speed).toBeCloseTo(2, 5)
    expect(doubled.positionSecs).toBeGreaterThan(0.15)
    expect(doubled.positionSecs).toBeLessThan(0.28)
  })

  test("extracts full-file peaks in the background", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-peaks-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 220, 0.35)
    const player = spawn()
    player.requestFilePeaks(path)
    let snap = player.snapshot()
    for (let i = 0; i < 80 && !snap.filePeaks?.length; i += 1) {
      await Bun.sleep(15)
      snap = player.snapshot()
    }
    expect(snap.filePeaksPath).toBe(path)
    expect(snap.filePeaks?.length).toBe(256)
    expect(snap.filePeaks?.some((value) => value > 0.15)).toBe(true)
    player.requestFilePeaks(path)
    expect(player.snapshot().filePeaks?.length).toBe(256)
  })

  test("rejects garbage audio", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "nope.wav")
    writeFileSync(path, "not audio")
    const player = spawn()
    expect(() => player.load(path)).toThrow()
  })

  test("fill path: position at speed != 1 reaches the end", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 0.4)
    const player = spawn()
    player.load(path)
    player.setSpeed(2)
    player.fillOutput(8820)
    player.fillOutput(1024)
    const doubled = player.snapshot()
    expect(doubled.ended).toBe(true)
    expect(doubled.playing).toBe(false)
    expect(doubled.positionSecs).toBeGreaterThan(0.35)

    player.seek(0)
    player.setSpeed(0.5)
    player.fillOutput(35280)
    player.fillOutput(2048)
    const half = player.snapshot()
    expect(half.ended).toBe(true)
    expect(half.playing).toBe(false)
  })

  test("fill path: speed change mid-track has no position jump", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 1.2)
    const player = spawn()
    player.load(path)
    player.fillOutput(4410)
    const before = player.snapshot().positionSecs
    expect(before).toBeGreaterThan(0.06)
    expect(before).toBeLessThan(0.16)
    player.setSpeed(2)
    const after = player.snapshot().positionSecs
    expect(Math.abs(after - before)).toBeLessThan(0.02)
    player.fillOutput(4410)
    const continued = player.snapshot().positionSecs
    expect(continued).toBeGreaterThan(after + 0.12)
    expect(continued).toBeLessThan(after + 0.28)
  })

  test("fill path: zero-duration track ends at EOF", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 0.25)
    const player = spawn()
    player.load(path)
    player.debugSetDurationSecs(0)
    expect(player.snapshot().durationSecs).toBe(0)
    for (let i = 0; i < 40 && !player.snapshot().ended; i += 1) {
      player.fillOutput(4096)
    }
    const snap = player.snapshot()
    expect(snap.ended).toBe(true)
    expect(snap.playing).toBe(false)
    expect(snap.positionSecs).toBeGreaterThan(0.15)
  })

  test("fill path: Play after end restarts from 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 0.25)
    const player = spawn()
    player.load(path)
    for (let i = 0; i < 40 && !player.snapshot().ended; i += 1) {
      player.fillOutput(4096)
    }
    expect(player.snapshot().ended).toBe(true)
    expect(player.snapshot().playing).toBe(false)
    player.play()
    const restarted = player.snapshot()
    expect(restarted.playing).toBe(true)
    expect(restarted.ended).toBe(false)
    expect(restarted.positionSecs).toBeLessThan(0.04)
    player.fillOutput(4410)
    const moving = player.snapshot()
    expect(moving.positionSecs).toBeGreaterThan(0.06)
    expect(moving.positionSecs).toBeLessThan(0.16)
  })

  test("beginLoad exposes loading without blocking", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-player-"))
    const path = join(dir, "tone.wav")
    writeSineWav(path, 440, 0.3)
    const player = spawn()
    player.beginLoad(path)
    const first = player.snapshot()
    expect(first.loading || first.path === path).toBe(true)
    for (let i = 0; i < 80 && player.snapshot().loading; i += 1) {
      await Bun.sleep(5)
    }
    const loaded = player.snapshot()
    expect(loaded.loading).toBe(false)
    expect(loaded.path).toBe(path)
    expect(loaded.error).toBeUndefined()
  })
})
