/** Player chrome sizes and seek labels. Independent of the library hit/scroll helpers. */

import { formatTime } from "./player-runtime.ts"
import { measure, space } from "./theme.ts"

/** Two-row Apple Music / ElevenLabs bar. Play is 40; every other control is ≥32. */
export const PLAYER_HEIGHT = 76
export const PLAYER_WRAP = 8
export const PLAYER_PLAY = 40
export const PLAYER_CONTROL = 32
export const PLAYER_COVER = 40
export const PLAYER_TITLE = 168
export const PLAYER_SEEK_HIT = 36
export const PLAYER_SEEK_TRACK = 6
export const PLAYER_VOLUME_WIDTH = 88
export const PLAYER_VOLUME_ICON = 16
export const PLAYER_SPEED_MIN = 40
export const PLAYER_CLUSTER_GAP = 8

export const PLAYER_SIDE_LEFT = PLAYER_COVER + PLAYER_CLUSTER_GAP + PLAYER_TITLE

export const PLAYER_SIDE_RIGHT =
  PLAYER_CONTROL +
  PLAYER_CLUSTER_GAP +
  PLAYER_VOLUME_WIDTH +
  PLAYER_CLUSTER_GAP +
  PLAYER_SPEED_MIN +
  PLAYER_CLUSTER_GAP +
  PLAYER_CONTROL +
  PLAYER_CLUSTER_GAP +
  PLAYER_CONTROL

export const PLAYER_STACK = PLAYER_HEIGHT + PLAYER_WRAP * 2

/** Shuffle, previous, play, next, repeat. */
const PLAYER_TRANSPORT = PLAYER_PLAY + PLAYER_CONTROL * 4 + PLAYER_CLUSTER_GAP * 4
/** Elapsed and remaining labels, their gaps, and the scrub track's minimum. */
const PLAYER_SEEK_MIN = measure.seekTime * 2 + PLAYER_CLUSTER_GAP * 2 + measure.seekTrackMin
/**
 * Narrowest main column the bar fits without clipping: both fixed sides, the center column's
 * wider row, the bar's two gaps and two paddings, and its outer padding on each edge.
 */
export const PLAYER_MIN = PLAYER_SIDE_LEFT + PLAYER_SIDE_RIGHT + Math.max(PLAYER_TRANSPORT, PLAYER_SEEK_MIN) + space[4] * 6

export const shownPosition = (positionSecs: number, duration: number, dragRatio: number | null): number => {
  if (dragRatio != null && duration > 0) return Math.min(duration, Math.max(0, dragRatio * duration))
  if (!Number.isFinite(positionSecs) || positionSecs < 0) return 0
  return Math.min(duration > 0 ? duration : positionSecs, positionSecs)
}

export const remainingSecs = (positionSecs: number, duration: number, dragRatio: number | null): number => {
  const elapsed = shownPosition(positionSecs, duration, dragRatio)
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return Math.max(0, duration - elapsed)
}

export const elapsedLabel = (positionSecs: number, duration: number, dragRatio: number | null): string =>
  formatTime(shownPosition(positionSecs, duration, dragRatio))

export const remainingLabel = (positionSecs: number, duration: number, dragRatio: number | null): string =>
  `-${formatTime(remainingSecs(positionSecs, duration, dragRatio))}`

export const controlBox = (kind: "play" | "control"): number => (kind === "play" ? PLAYER_PLAY : PLAYER_CONTROL)

export type PlayButtonState = "disabled" | "idle" | "ready" | "playing"

/** Nothing loaded is idle/disabled, never the filled primary circle. */
export const playButtonState = (loaded: boolean, playing: boolean, canStart: boolean): PlayButtonState => {
  if (!loaded && !canStart) return "disabled"
  if (!loaded) return "idle"
  if (playing) return "playing"
  return "ready"
}

export const playButtonPaint = (state: PlayButtonState) => {
  const live = state === "ready" || state === "playing"
  return {
    fill: live ? ("primary" as const) : ("none" as const),
    icon: (state === "playing" ? "pause" : "play") as "play" | "pause",
    radius: "full" as const,
    size: PLAYER_PLAY,
    disabled: state === "disabled",
    label: state === "playing" ? "Pause" : "Play",
  }
}
