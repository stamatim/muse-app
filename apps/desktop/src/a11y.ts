/** AccessKit props for gpuix 0.8+. A node is announced only with a role (and an id, which gpuix always sets). */

export type A11yRole =
  | "button"
  | "slider"
  | "switch"
  | "tab"
  | "tablist"
  | "menu"
  | "menuitem"
  | "menuitemradio"
  | "listbox"
  | "option"
  | "status"
  | "dialog"
  | "separator"
  | "heading"
  | "navigation"
  | "toolbar"
  | "list"
  | "listitem"
  | "progressbar"
  | "searchbox"
  | "textbox"
  | "radio"
  | "radiogroup"
  | "tooltip"

export type A11yProps = {
  role?: A11yRole
  "aria-label"?: string
  "aria-description"?: string
  "aria-expanded"?: boolean
  "aria-selected"?: boolean
  "aria-checked"?: boolean
  "aria-pressed"?: boolean
  "aria-valuetext"?: string
  "aria-level"?: number
}

export const a11y = (props: A11yProps): A11yProps => props

export const isActivateKey = (key: string): boolean => {
  const k = key.toLowerCase()
  return k === "enter" || k === "space" || k === " "
}

export const volumeValueText = (value: number): string => {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return `${pct} percent`
}

export const seekValueText = (position: string, duration: string): string => `${position} of ${duration}`

export const nowPlayingAnnounce = (
  title: string,
  artist: string | null | undefined,
  playing: boolean,
  loaded: boolean,
): string => {
  if (!loaded) return "Nothing playing"
  const who = artist?.trim() ? `${title}, ${artist}` : title
  return playing ? `Now playing ${who}` : `Paused ${who}`
}

export const trackRowLabel = (
  title: string,
  artist: string | null | undefined,
  duration: string,
  playable: boolean,
): string => {
  const parts = [title]
  if (artist?.trim()) parts.push(artist)
  parts.push(duration)
  if (!playable) parts.push("Unplayable")
  return parts.join(", ")
}
