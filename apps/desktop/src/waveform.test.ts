import { describe, expect, test } from "bun:test"

import {
  WAVE_BARS,
  barHeight,
  downsampleLive,
  idleEnvelope,
  paintLivePeaks,
  pulseScale,
  seedEnvelope,
} from "./waveform.ts"

describe("waveform scrubber", () => {
  test("seeds a stable, distinct envelope per path", () => {
    const a = seedEnvelope("/vault/inbox/dusk.wav")
    const b = seedEnvelope("/vault/inbox/dusk.wav")
    const c = seedEnvelope("/vault/inbox/folded.wav")
    expect(a).toHaveLength(WAVE_BARS)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
    expect(Math.max(...a)).toBeGreaterThan(0.3)
    expect(Math.min(...a)).toBeGreaterThan(0)
  })

  test("paints live energy around the playhead without flattening on silence", () => {
    const seeded = seedEnvelope("track")
    const silent = paintLivePeaks(seeded, Array.from({ length: 128 }, () => 0), 0.5)
    expect(silent).toEqual(seeded)
    const loud = Array.from({ length: 128 }, () => 0.9)
    const painted = paintLivePeaks(seeded, loud, 0.5)
    const mid = painted[Math.round((painted.length - 1) * 0.5)] ?? 0
    const edge = painted[0] ?? 0
    expect(mid).toBeGreaterThan(edge)
    expect(mid).toBeGreaterThan(0.4)
  })

  test("downsamples live taps and keeps a calm idle pulse", () => {
    expect(downsampleLive([0, 1, 0, 1], 2)).toEqual([1, 1])
    expect(idleEnvelope(8, 1)).toHaveLength(8)
    expect(pulseScale(true, 0)).toBe(1)
    expect(pulseScale(false, 0)).toBeGreaterThan(0.8)
    expect(barHeight(0, 28)).toBe(3)
    expect(barHeight(1, 28)).toBe(28)
  })
})
