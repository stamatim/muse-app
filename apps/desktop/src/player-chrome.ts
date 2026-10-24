/** Player chrome sizes and seek labels. Independent of the library hit/scroll helpers. */

import { formatTime } from "./player-runtime.ts"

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
  PLAYER_VOLUME_ICON +
  PLAYER_CLUSTER_GAP +
  PLAYER_VOLUME_WIDTH +
  PLAYER_CLUSTER_GAP +
  PLAYER_SPEED_MIN +
  PLAYER_CLUSTER_GAP +
  PLAYER_CONTROL +
  PLAYER_CLUSTER_GAP +
  PLAYER_CONTROL

export const PLAYER_STACK = PLAYER_HEIGHT + PLAYER_WRAP * 2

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
