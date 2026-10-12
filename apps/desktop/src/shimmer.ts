/** Opacity pulse for busy labels. gpuix cannot clip a CSS shimmer gradient. */

export const SHIMMER_PERIOD_MS = 1600
export const SHIMMER_MIN = 0.46
export const SHIMMER_MAX = 1

export const shimmerOpacity = (nowMs: number, periodMs = SHIMMER_PERIOD_MS): number => {
  const period = periodMs > 0 ? periodMs : SHIMMER_PERIOD_MS
  const phase = (Math.max(0, nowMs) / period) * Math.PI * 2
  const t = 0.5 + 0.5 * Math.sin(phase)
  return SHIMMER_MIN + (SHIMMER_MAX - SHIMMER_MIN) * t
}
