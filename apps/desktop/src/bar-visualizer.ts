import { downsampleLive } from "./waveform.ts"

/** Compact now-playing spectrum. Enough bars to read, not a 128-wide hairline. */
export const VIS_BARS = 12

export type VisMode = "idle" | "paused" | "wave" | "loading"

/** Paused and silent bars hold still: motion that runs on its own needs a way to stop it (WCAG 2.2.2). */
const PAUSED_HEIGHT = 0.2
const SILENT_HEIGHT = 0.24

export const visMode = (input: { loaded: boolean; playing: boolean; buffering?: boolean; reduced?: boolean }): VisMode => {
  // Reduce motion freezes the live bars too; the Play / Pause glyph still carries the state.
  if (input.reduced) return input.loaded ? "paused" : "idle"
  if (input.buffering) return "loading"
  if (input.playing) return "wave"
  if (input.loaded) return "paused"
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
  if (mode === "paused") return Array.from({ length: columns }, () => PAUSED_HEIGHT)
  const bands = downsampleLive([...spectrum], columns)
  const energy = bands.reduce((sum, value) => sum + value, 0) / Math.max(1, bands.length)
  if (energy < 0.03) return Array.from({ length: columns }, () => SILENT_HEIGHT)
  return bands.map((value) => Math.max(0.16, Math.min(1, value)))
}
