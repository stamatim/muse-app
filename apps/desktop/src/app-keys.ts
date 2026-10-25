/** Window-level Muse shortcuts. Seek step matches the player skip labels. */

export const SEEK_STEP_SECS = 10

export type KeyMods = {
  shift?: boolean
  cmd?: boolean
  ctrl?: boolean
}

export type AppKey =
  | { type: "toggle-inspector" }
  | { type: "play-pause" }
  | { type: "play-selected" }
  | { type: "seek"; delta: number }
  | { type: "move"; delta: number; extend: boolean }
  | { type: "move-edge"; edge: "start" | "end"; extend: boolean }
  | { type: "select-all" }
  | { type: "dismiss" }
  | { type: "command-palette" }
  | { type: "queue-prev" }
  | { type: "queue-next" }
  | { type: "toggle-mute" }

const normalizeKey = (key: string): string => key.toLowerCase()

export const interpretKey = (
  key: string,
  mods: KeyMods | null | undefined,
  gate: { typing: boolean; chrome?: boolean } | boolean,
): AppKey | null => {
  const typing = typeof gate === "boolean" ? gate : gate.typing
  const chrome = typeof gate === "boolean" ? false : Boolean(gate.chrome)
  const k = normalizeKey(key)
  const shift = Boolean(mods?.shift)
  const chord = Boolean(mods?.cmd || mods?.ctrl)

  if (chord && (k === "i" || k === "\\" || k === "]")) return { type: "toggle-inspector" }
  if (chord && k === "k") return { type: "command-palette" }
  if (chord && k === "left") return { type: "queue-prev" }
  if (chord && k === "right") return { type: "queue-next" }
  if (k === "escape") return { type: "dismiss" }
  if (typing) return null
  if (chrome) return null
  if (k === "m") return { type: "toggle-mute" }
  if (k === "space" || k === " ") return { type: "play-pause" }
  if (k === "enter") return { type: "play-selected" }
  if (k === "left") return { type: "seek", delta: -SEEK_STEP_SECS }
  if (k === "right") return { type: "seek", delta: SEEK_STEP_SECS }
  if (k === "up") return { type: "move", delta: -1, extend: shift }
  if (k === "down") return { type: "move", delta: 1, extend: shift }
  if (k === "home") return { type: "move-edge", edge: "start", extend: shift }
  if (k === "end") return { type: "move-edge", edge: "end", extend: shift }
  if (chord && k === "a") return { type: "select-all" }
  return null
}

export const seekTarget = (positionSecs: number, durationSecs: number, delta: number): number => {
  const duration = Number.isFinite(durationSecs) && durationSecs > 0 ? durationSecs : 0
  return Math.min(duration, Math.max(0, positionSecs + delta))
}
