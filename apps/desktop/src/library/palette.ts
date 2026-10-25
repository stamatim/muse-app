import type { TrackActionId } from "../track-actions.ts"
import type { View } from "./types.ts"

export const PALETTE_ROOMS = {
  "go-inbox": "inbox",
  "go-collection": "collection",
  "go-dj": "dj",
  "go-cold": "cold",
  "go-settings": "settings",
} as const satisfies Record<string, View>

export const TRACK_PALETTE_IDS: Record<string, TrackActionId> = {
  "track-play": "play",
  "track-play-next": "play-next",
  "track-add-queue": "add-queue",
  "track-reveal": "reveal",
  "track-copy": "copy-path",
  "track-identify": "identify",
  "track-process": "process",
  "track-dj-on": "dj-on",
  "track-dj-off": "dj-off",
  "track-cold": "cold",
  "track-trash": "trash",
}

export const paletteRoom = (id: string): View | undefined => {
  if (id in PALETTE_ROOMS) return PALETTE_ROOMS[id as keyof typeof PALETTE_ROOMS]
  return undefined
}

export const paletteTrackAction = (id: string): TrackActionId | undefined => TRACK_PALETTE_IDS[id]
