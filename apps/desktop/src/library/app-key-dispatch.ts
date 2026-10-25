import type { AppKey } from "../app-keys.ts"
import { interpretMenuKey } from "../menu-nav.ts"

export type DismissTarget = "palette" | "now-playing" | "menu" | "sort" | "dirty" | "trash" | "toast"

export type OverlayState = {
  paletteOpen: boolean
  nowPlayingOpen: boolean
  menu: unknown | null
  sortOpen: boolean
  dirtyAsk: unknown | null
  trashAsk: unknown | null
  toastCount: number
}

export type AppCommandAction =
  | { type: "toggle-palette" }
  | { type: "toggle-inspector" }
  | { type: "dismiss"; target: DismissTarget }
  | { type: "ignore" }
  | { type: "play-pause" }
  | { type: "play-selected" }
  | { type: "queue-prev" }
  | { type: "queue-next" }
  | { type: "toggle-mute" }
  | { type: "seek"; delta: number }
  | { type: "move"; delta: number; extend: boolean }
  | { type: "move-edge"; edge: "start" | "end"; extend: boolean }
  | { type: "select-all" }

export const nextDismiss = (overlays: OverlayState): DismissTarget | null => {
  if (overlays.paletteOpen) return "palette"
  if (overlays.nowPlayingOpen) return "now-playing"
  if (overlays.menu) return "menu"
  if (overlays.sortOpen) return "sort"
  if (overlays.dirtyAsk) return "dirty"
  if (overlays.trashAsk) return "trash"
  if (overlays.toastCount) return "toast"
  return null
}

/** Window-level command after overlay priority. Space still play/pauses while a menu is open. */
export const resolveAppCommand = (
  command: AppKey,
  overlays: OverlayState,
  key: string,
): AppCommandAction | null => {
  if (command.type === "command-palette") return { type: "toggle-palette" }
  if (command.type === "toggle-inspector") return { type: "toggle-inspector" }
  if (command.type === "dismiss") {
    const target = nextDismiss(overlays)
    return target ? { type: "dismiss", target } : null
  }
  if (overlays.paletteOpen) return { type: "ignore" }
  if (overlays.menu || overlays.sortOpen) {
    if (command.type === "play-pause" && !interpretMenuKey(key)) return { type: "play-pause" }
    return { type: "ignore" }
  }
  return command
}
