import type { TrackRecord, TrackSort } from "@muse/domain"

import type { MuseSession } from "../runtime.ts"
import type { View } from "./types.ts"

export const LIST_WINDOW = 60

export type TrackListQuery = {
  search: string
  sortBy: TrackSort
  sortDir: "asc" | "desc"
}

/** Rooms read from the session cache; Settings is not a track list. */
export const listTracks = (
  session: MuseSession | null,
  view: View,
  query: TrackListQuery,
): TrackRecord[] => {
  if (!session || view === "settings") return []
  return session.tracks(view, query)
}

export const tracksByPaths = (
  session: MuseSession | null,
  paths: readonly string[],
): TrackRecord[] => {
  if (!session) return []
  return paths
    .map((path) => session.cache.byPath(path))
    .filter((track): track is TrackRecord => Boolean(track))
}

export const windowEnd = (length: number, listStart: number, window = LIST_WINDOW): number =>
  Math.min(length, listStart + window)

/** Keep the virtual list start a few rows above the first painted index. */
export const prefetchListStart = (startIndex: number, window = LIST_WINDOW): number =>
  Math.max(0, Math.floor(startIndex) - window / 4)

export const listStartForQueryChange = 0
