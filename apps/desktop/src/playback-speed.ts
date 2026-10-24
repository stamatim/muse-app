/** Player tempo. Pitch follows; the engine has no WSOLA / time-stretch. */

export const SPEED_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const

export const DEFAULT_SPEED = 1

export type PlaybackSpeed = (typeof SPEED_STEPS)[number]

const nearest = (value: number): PlaybackSpeed => {
  let best: PlaybackSpeed = DEFAULT_SPEED
  let delta = Infinity
  for (const step of SPEED_STEPS) {
    const d = Math.abs(step - value)
    if (d < delta) {
      best = step
      delta = d
    }
  }
  return best
}

export const clampSpeed = (value: number | null | undefined): PlaybackSpeed => {
  if (value == null || !Number.isFinite(value)) return DEFAULT_SPEED
  return nearest(value)
}

export const cycleSpeed = (value: number, delta = 1): PlaybackSpeed => {
  const current = clampSpeed(value)
  const index = SPEED_STEPS.indexOf(current)
  const next = (index + delta + SPEED_STEPS.length) % SPEED_STEPS.length
  return SPEED_STEPS[next] ?? DEFAULT_SPEED
}

export const formatSpeed = (value: number): string => {
  const speed = clampSpeed(value)
  return speed === 1 ? "1×" : `${speed}×`
}
