import type { Source } from "@muse/contract"

export type Place = Source | "All" | "Library" | "Cold storage" | "History" | "Settings"

/** The Inbox's Source a place shows, null for all of them, or undefined for another room. */
export const inboxSource = (place: Place): Source | null | undefined => {
  if (place === "All") return null
  return place === "Library" || place === "Cold storage" || place === "History" || place === "Settings"
    ? undefined
    : place
}

/** ⌘1, ⌘2 and ⌘3. */
export const ROOM_KEYS: Readonly<Record<string, Place>> = { 1: "All", 2: "Library", 3: "Cold storage" }
