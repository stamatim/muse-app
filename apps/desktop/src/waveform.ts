import { measure, space, stroke } from "./theme.ts"

/** Bars in the player scrubber. Dense enough to read, not a 128-wide hairline. */
export const WAVE_BARS = 80

const fnv = (input: string): number => {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(i), 16777619)
  }
  return hash >>> 0
}

/**
 * Calm placeholder envelope for a path. The engine only exposes a live tap of
 * the current buffer (`visualizer.waveform`, 128 signed peaks), not a decoded
 * full-file waveform. Seeding a deterministic shape means the scrubber looks
 * like a track immediately; live peaks paint over it as playback advances.
 */
export const seedEnvelope = (key: string, bars = WAVE_BARS): number[] => {
  const salt = fnv(key || "idle")
  const lobes = 2.1 + (salt % 5) * 0.18
  const shimmer = 7 + (salt % 6)
  const phase = ((salt % 360) / 360) * Math.PI * 2
  return Array.from({ length: bars }, (_, i) => {
    const t = bars <= 1 ? 0 : i / (bars - 1)
    const hill = 0.2 + 0.42 * Math.sin(Math.PI * t)
    const detail = 0.18 * Math.abs(Math.sin(t * Math.PI * lobes + phase))
    const grain = 0.1 * Math.abs(Math.sin(t * Math.PI * shimmer + phase * 0.5))
    return Math.min(1, hill + detail + grain)
  })
}

export const idleEnvelope = (bars = WAVE_BARS, pulse = 1): number[] =>
  seedEnvelope("muse:idle", bars).map((value) => value * (0.34 + 0.16 * pulse))

const absPeak = (value: number): number => Math.min(1, Math.abs(value))

/** Downsample a live tap onto `count` magnitude bars. */
export const downsampleLive = (live: number[], count: number): number[] => {
  if (count <= 0) return []
  if (live.length === 0) return Array.from({ length: count }, () => 0)
  if (live.length === count) return live.map(absPeak)
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor((i * live.length) / count)
    const end = Math.max(start + 1, Math.floor(((i + 1) * live.length) / count))
    let peak = 0
    for (let j = start; j < end && j < live.length; j += 1) {
      peak = Math.max(peak, absPeak(live[j] ?? 0))
    }
    return peak
  })
}

/**
 * Write the current live window onto the cached full-track bars around `progress`.
 * Empty / silent taps are ignored so a pause does not flatten the scrubber.
 */
export const paintLivePeaks = (
  cached: number[],
  live: number[],
  progress: number,
): number[] => {
  if (cached.length === 0 || live.length === 0) return cached
  const energy = live.reduce((sum, value) => sum + absPeak(value), 0) / live.length
  if (energy < 0.02) return cached
  const next = cached.slice()
  const window = Math.max(6, Math.round(live.length / 16))
  const center = Math.round(Math.min(1, Math.max(0, progress)) * (next.length - 1))
  const start = Math.max(0, center - Math.floor(window / 2))
  const end = Math.min(next.length, start + window)
  const sampled = downsampleLive(live, end - start)
  for (let i = 0; i < sampled.length; i += 1) {
    const index = start + i
    const incoming = sampled[i] ?? 0
    const previous = next[index] ?? 0
    next[index] = Math.min(1, previous * 0.45 + incoming * 0.55)
  }
  return next
}

export const pulseScale = (playing: boolean, nowMs: number): number => {
  if (playing) return 1
  return 0.86 + 0.14 * (0.5 + 0.5 * Math.sin(nowMs / 900))
}

export const barHeight = (magnitude: number, maxPx: number, pulse = 1): number => {
  const value = Math.min(1, Math.max(0, magnitude)) * pulse
  return Math.max(3, Math.round(value * maxPx))
}

export type ScrubGeometry = { left: number; width: number }

/** Build a window-x → ratio map from two or more (x, ratio) samples. */
export const geometryFromSamples = (
  samples: { x: number; ratio: number }[],
): ScrubGeometry | null => {
  let left: { x: number; ratio: number } | null = null
  let right: { x: number; ratio: number } | null = null
  for (const sample of samples) {
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.ratio)) continue
    if (!left || sample.ratio < left.ratio) left = sample
    if (!right || sample.ratio > right.ratio) right = sample
  }
  if (!left || !right || Math.abs(right.ratio - left.ratio) < 0.02) return null
  const width = (right.x - left.x) / (right.ratio - left.ratio)
  if (!Number.isFinite(width) || Math.abs(width) < 8) return null
  return { left: left.x - left.ratio * width, width }
}

export const ratioAtX = (x: number, geometry: ScrubGeometry): number => {
  if (geometry.width === 0) return 0
  return Math.min(1, Math.max(0, (x - geometry.left) / geometry.width))
}

export const throttleMs = (lastAt: number, now: number, gap = 80): boolean => now - lastAt >= gap

export const DRAG_THRESHOLD_PX = 3
export const SETTLE_EPS = 0.008

export const WAVEFORM_TIME_COL = 40
export const VOLUME_WIDTH = 72
export const VOLUME_ICON = 16

/**
 * Floating player chrome. Window-x insets must match `PlayerBar`:
 * sidebar + divider + wrap pad + inner pad + cover/title/transport/time.
 */
export const WAVEFORM_INSET_LEFT =
  measure.sidebar +
  stroke.hairline +
  space[4] +
  space[4] +
  measure.playerCover +
  space[3] +
  measure.playerTitle +
  space[4] +
  measure.icon +
  space[2] +
  measure.play +
  space[2] +
  measure.icon +
  space[4] +
  WAVEFORM_TIME_COL +
  space[2]

export const WAVEFORM_INSET_RIGHT =
  space[2] +
  WAVEFORM_TIME_COL +
  space[4] +
  VOLUME_ICON +
  space[2] +
  VOLUME_WIDTH +
  space[4] +
  space[4]

export const waveformGeometry = (windowWidth: number): ScrubGeometry => ({
  left: WAVEFORM_INSET_LEFT,
  width: Math.max(8, windowWidth - WAVEFORM_INSET_LEFT - WAVEFORM_INSET_RIGHT),
})

export type ScrubPhase = "idle" | "armed" | "dragging" | "settling"

export const shouldBeginDrag = (startX: number, x: number): boolean =>
  Math.abs(x - startX) >= DRAG_THRESHOLD_PX

export const shouldSettle = (preview: number, progress: number): boolean =>
  Math.abs(preview - progress) <= SETTLE_EPS

export const displayRatio = (
  preview: number | null,
  hover: number | null,
  progress: number,
): number => preview ?? hover ?? progress

/** One playhead only — never two adjacent bars both marked as the head. */
export const playheadBar = (shown: number, barCount: number): number => {
  if (barCount <= 1) return 0
  return Math.round(Math.min(1, Math.max(0, shown)) * (barCount - 1))
}

