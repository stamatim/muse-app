import { describe, expect, test } from "bun:test"

import { measure } from "./theme.ts"
import {
  WAVE_BARS,
  WAVEFORM_INSET_LEFT,
  WAVEFORM_INSET_RIGHT,
  barHeight,
  displayRatio,
  downsampleLive,
  geometryFromSamples,
  idleEnvelope,
  paintLivePeaks,
  playheadBar,
  pulseScale,
  ratioAtX,
  seedEnvelope,
  shouldBeginDrag,
  shouldSettle,
  throttleMs,
  waveformGeometry,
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

  test("maps window x to a seek ratio from two samples", () => {
    const geo = geometryFromSamples([
      { x: 100, ratio: 0 },
      { x: 300, ratio: 1 },
    ])
    expect(geo).toEqual({ left: 100, width: 200 })
    expect(ratioAtX(100, geo!)).toBe(0)
    expect(ratioAtX(200, geo!)).toBe(0.5)
    expect(ratioAtX(400, geo!)).toBe(1)
    expect(throttleMs(0, 80)).toBe(true)
    expect(throttleMs(0, 40)).toBe(false)
  })

  test("maps window x across the full waveform from floating player chrome", () => {
    expect(WAVEFORM_INSET_LEFT).toBe(485)
    expect(WAVEFORM_INSET_RIGHT).toBe(276)
    expect(WAVEFORM_INSET_LEFT).toBeGreaterThan(measure.sidebar)
    expect(WAVEFORM_INSET_RIGHT).toBeGreaterThan(80)
    const geo = waveformGeometry(1280)
    expect(geo.left).toBe(WAVEFORM_INSET_LEFT)
    expect(geo.width).toBe(1280 - WAVEFORM_INSET_LEFT - WAVEFORM_INSET_RIGHT)
    expect(ratioAtX(WAVEFORM_INSET_LEFT, geo)).toBe(0)
    expect(ratioAtX(WAVEFORM_INSET_LEFT + geo.width / 2, geo)).toBe(0.5)
    expect(ratioAtX(WAVEFORM_INSET_LEFT + geo.width, geo)).toBe(1)
    expect(ratioAtX(0, geo)).toBe(0)
    expect(ratioAtX(2000, geo)).toBe(1)
  })

  test("drag state machine keeps preview until playback settles", () => {
    expect(shouldBeginDrag(100, 101)).toBe(false)
    expect(shouldBeginDrag(100, 104)).toBe(true)
    expect(displayRatio(0.4, 0.1, 0.2)).toBe(0.4)
    expect(displayRatio(null, 0.1, 0.2)).toBe(0.1)
    expect(displayRatio(null, null, 0.2)).toBe(0.2)
    expect(shouldSettle(0.5, 0.5)).toBe(true)
    expect(shouldSettle(0.5, 0.49)).toBe(false)
    expect(playheadBar(0.5, 80)).toBe(40)
    expect(playheadBar(0.5, 80)).toBe(playheadBar(0.5 + 1 / 200, 80))
  })
})
