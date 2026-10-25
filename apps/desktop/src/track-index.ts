import type { TrackRecord } from "@muse/domain"

/** O(1) path lookup for the player bar and queue. Rebuild when the track list identity changes. */
export const tracksByPath = (tracks: readonly TrackRecord[]): Map<string, TrackRecord> => {
  const map = new Map<string, TrackRecord>()
  for (const track of tracks) map.set(track.path, track)
  return map
}

export const trackAt = (byPath: Map<string, TrackRecord>, path: string | null | undefined): TrackRecord | null =>
  path ? (byPath.get(path) ?? null) : null
