import type { Room } from "@muse/domain"

import { GAP } from "../layout.ts"
import { stroke } from "../theme.ts"

export type View = Room | "settings"

/** Right inset after a row's "…" slot, so its glyph sits near the pane's right spine. */
export const ROW_TRAIL = GAP.md - stroke.hairline
/** Extra air between the right-aligned Time column and the left-aligned Quality column. */
export const QUALITY_GUTTER = GAP.md

export type PendingUndo =
  | { kind: "trash"; items: { original: string; trashed: string }[] }
  | { kind: "relocate"; items: { path: string; room: Room }[] }

export const VIEWS: { id: View; label: string; icon: "inbox" | "collection" | "dj" | "cold" | "settings" }[] = [
  { id: "inbox", label: "Inbox", icon: "inbox" },
  { id: "collection", label: "Collection", icon: "collection" },
  { id: "dj", label: "DJ library", icon: "dj" },
  { id: "cold", label: "Cold storage", icon: "cold" },
  { id: "settings", label: "Settings", icon: "settings" },
]

export const emptyTags = {
  title: "",
  artist: "",
  albumArtist: "",
  album: "",
  date: "",
  trackNumber: "",
  genres: "",
  remixer: "",
  label: "",
}

export type TagDraft = typeof emptyTags

export const TAG_FIELDS = [
  ["title", "Title"],
  ["artist", "Artist"],
  ["albumArtist", "Album artist"],
  ["album", "Album"],
  ["date", "Date"],
  ["trackNumber", "Track number"],
  ["genres", "Genres"],
  ["remixer", "Remixer"],
  ["label", "Label"],
] as const satisfies ReadonlyArray<readonly [keyof TagDraft, string]>
