import { downsampleLive, pulseScale } from "./waveform.ts"

/** Compact now-playing spectrum. Enough bars to read, not a 128-wide hairline. */
export const VIS_BARS = 12

export type VisMode = "idle" | "pulse" | "wave" | "loading"

export const visMode = (input: { loaded: boolean; playing: boolean; buffering?: boolean }): VisMode => {
  if (input.buffering) return "loading"
  if (input.playing) return "wave"
  if (input.loaded) return "pulse"
  return "idle"
}

/** Outside-in pair bounce, from ElevenLabs `generateConnectingSequenceBar`. */
export const loadingSequence = (columns: number): number[][] => {
  if (columns <= 0) return []
  const seq: number[][] = []
  for (let x = 0; x < columns; x += 1) seq.push([x, columns - 1 - x])
  return seq
}

export const loadingHighlight = (columns: number, nowMs: number, intervalMs = 90): number[] => {
  const seq = loadingSequence(columns)
  if (seq.length === 0) return []
  const frame = Math.floor(Math.max(0, nowMs) / intervalMs) % seq.length
  return seq[frame] ?? []
}

export const visHeights = (
  spectrum: readonly number[],
  mode: VisMode,
  nowMs: number,
  columns = VIS_BARS,
): number[] => {
  if (columns <= 0) return []
  if (mode === "idle") return Array.from({ length: columns }, () => 0.16)
  if (mode === "loading") {
    const lit = new Set(loadingHighlight(columns, nowMs))
    return Array.from({ length: columns }, (_, i) => (lit.has(i) ? 0.78 : 0.18))
  }
  if (mode === "pulse") {
    const pulse = pulseScale(false, nowMs)
    return Array.from({ length: columns }, () => 0.2 * pulse)
  }
  const bands = downsampleLive([...spectrum], columns)
  const energy = bands.reduce((sum, value) => sum + value, 0) / Math.max(1, bands.length)
  if (energy < 0.03) {
    const pulse = 0.86 + 0.14 * (0.5 + 0.5 * Math.sin(nowMs / 400))
    return Array.from({ length: columns }, () => 0.26 * pulse)
  }
  return bands.map((value) => Math.max(0.16, Math.min(1, value)))
}
