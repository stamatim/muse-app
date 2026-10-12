/** Mapping and fallback for decoded full-file peak buckets. */

export const FILE_PEAK_BARS = 80
const USABLE_EPS = 0.01

export type PeakPaintMode = "solid" | "peaks"

export const hasUsablePeaks = (peaks: number[] | null | undefined): peaks is number[] =>
  Boolean(peaks && peaks.length > 0 && peaks.some((value) => Math.abs(value) > USABLE_EPS))

export const downsampleFilePeaks = (peaks: readonly number[], bars: number): number[] => {
  if (bars <= 0) return []
  if (peaks.length === 0) return Array.from({ length: bars }, () => 0)
  if (peaks.length === bars) return peaks.map((value) => Math.min(1, Math.abs(value)))
  return Array.from({ length: bars }, (_, bucket) => {
    const start = Math.floor((bucket * peaks.length) / bars)
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * peaks.length) / bars))
    let peak = 0
    for (let i = start; i < end && i < peaks.length; i += 1) {
      peak = Math.max(peak, Math.min(1, Math.abs(peaks[i] ?? 0)))
    }
    return peak
  })
}

export const barPlayed = (index: number, count: number, progress: number): boolean => {
  if (count <= 0) return false
  return (index + 0.5) / count <= Math.min(1, Math.max(0, progress))
}

export const waveformPaintMode = (
  peaks: number[] | null | undefined,
  path: string | null | undefined,
  peaksPath: string | null | undefined,
): PeakPaintMode => {
  if (!path || !peaksPath || path !== peaksPath) return "solid"
  return hasUsablePeaks(peaks) ? "peaks" : "solid"
}

export const peaksForPath = (
  path: string | null | undefined,
  peaksPath: string | null | undefined,
  peaks: number[] | null | undefined,
): number[] | null => (waveformPaintMode(peaks, path, peaksPath) === "peaks" ? peaks! : null)
