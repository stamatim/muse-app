/** Emil / apple-design easing helpers. gpuix MotionEase accepts these tuples. */

export type Cubic = [number, number, number, number]

/** Strong ease-out (easing.dev). Entering and press. */
export const EASE_OUT: Cubic = [0.23, 1, 0.32, 1]
/** On-screen movement. */
export const EASE_IN_OUT: Cubic = [0.77, 0, 0.175, 1]

export const DURATION_SEC = {
  press: 0.14,
  enter: 0.16,
  exit: 0.12,
  move: 0.18,
} as const

export const DURATION_MS = {
  press: 140,
  enter: 160,
  exit: 120,
  move: 180,
} as const

export const clampUnit = (t: number): number => {
  if (!Number.isFinite(t)) return 0
  return Math.min(1, Math.max(0, t))
}

const sampleX = (t: number, x1: number, x2: number): number => {
  const rest = 1 - t
  return 3 * rest * rest * t * x1 + 3 * rest * t * t * x2 + t * t * t
}

const sampleDX = (t: number, x1: number, x2: number): number => {
  const rest = 1 - t
  return 3 * rest * rest * x1 + 6 * rest * t * (x2 - x1) + 3 * t * t * (1 - x2)
}

const sampleY = (t: number, y1: number, y2: number): number => {
  const rest = 1 - t
  return 3 * rest * rest * t * y1 + 3 * rest * t * t * y2 + t * t * t
}

const solveT = (x: number, x1: number, x2: number): number => {
  let t = x
  for (let i = 0; i < 8; i += 1) {
    const delta = sampleDX(t, x1, x2)
    if (Math.abs(delta) < 1e-6) break
    t = clampUnit(t - (sampleX(t, x1, x2) - x) / delta)
  }
  return t
}

/** CSS `cubic-bezier` sample at unit time. */
export const cubicBezier = (t: number, curve: Cubic | readonly [number, number, number, number]): number => {
  const u = clampUnit(t)
  if (u === 0 || u === 1) return u
  const [x1, y1, x2, y2] = curve
  return sampleY(solveT(u, x1, x2), y1, y2)
}

export const easeOut = (t: number): number => cubicBezier(t, EASE_OUT)
export const easeInOut = (t: number): number => cubicBezier(t, EASE_IN_OUT)

export const interpolate = (from: number, to: number, t: number, ease = easeOut): number =>
  from + (to - from) * ease(clampUnit(t))
