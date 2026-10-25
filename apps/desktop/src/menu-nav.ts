/**
 * Next enabled index from `from` in `delta` direction. Stops at the ends (menus do
 * not wrap). Start from -1 / length to find the first / last enabled item.
 * Returns -1 when nothing is enabled.
 */
export const stepEnabled = (enabled: readonly boolean[], from: number, delta: 1 | -1): number => {
  for (let index = from + delta; index >= 0 && index < enabled.length; index += delta) {
    if (enabled[index]) return index
  }
  if (from >= 0 && from < enabled.length && enabled[from]) return from
  return enabled.indexOf(true)
}

export type MenuKey =
  | { type: "move"; delta: 1 | -1 }
  | { type: "edge"; edge: "start" | "end" }
  | { type: "activate" }
  | { type: "dismiss" }

/** Arrow / Home / End / Enter / Escape. Space stays window play/pause. */
export const interpretMenuKey = (key: string): MenuKey | null => {
  const k = key.toLowerCase()
  if (k === "up") return { type: "move", delta: -1 }
  if (k === "down") return { type: "move", delta: 1 }
  if (k === "home") return { type: "edge", edge: "start" }
  if (k === "end") return { type: "edge", edge: "end" }
  if (k === "enter") return { type: "activate" }
  if (k === "escape") return { type: "dismiss" }
  return null
}

export const applyMenuKey = (
  enabled: readonly boolean[],
  from: number,
  key: Extract<MenuKey, { type: "move" } | { type: "edge" }>,
): number => {
  if (key.type === "edge") {
    return key.edge === "start" ? stepEnabled(enabled, -1, 1) : stepEnabled(enabled, enabled.length, -1)
  }
  return stepEnabled(enabled, from, key.delta)
}
