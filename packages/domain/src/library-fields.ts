import { formatBpm, parseBpm } from "./bpm.ts"
import { camelotOf, parseKey } from "./musical-key.ts"
import type { AudioTags, TrackRecord } from "./types.ts"

export type LibraryFields = Pick<TrackRecord, "bpm" | "musicalKey" | "bpmUserEdited" | "keyUserEdited">

export const emptyLibraryFields = (): LibraryFields => ({
  bpm: null,
  musicalKey: null,
  bpmUserEdited: false,
  keyUserEdited: false,
})

/** Keep a user edit; otherwise take the freshly read tag. */
export const mergeLibraryFields = (existing: LibraryFields | undefined, tags: AudioTags): LibraryFields => ({
  bpm: existing?.bpmUserEdited ? (existing.bpm ?? null) : parseBpm(tags.bpm),
  musicalKey: existing?.keyUserEdited ? (existing.musicalKey ?? null) : camelotOf(tags.key),
  bpmUserEdited: existing?.bpmUserEdited ?? false,
  keyUserEdited: existing?.keyUserEdited ?? false,
})

export type LibraryFieldDraft = {
  bpm?: string | null
  key?: string | null
}

/**
 * Apply inspector edits. Invalid text leaves that field unchanged so a typo
 * does not wipe a good value. Empty text clears the field and still counts as an edit.
 */
export const applyLibraryFieldEdits = (track: TrackRecord, input: LibraryFieldDraft): TrackRecord => {
  const next = { ...track }
  if (input.bpm !== undefined) {
    const trimmed = input.bpm?.trim() ?? ""
    if (trimmed === "") {
      next.bpm = null
      next.bpmUserEdited = true
    } else {
      const parsed = parseBpm(trimmed)
      if (parsed != null) {
        next.bpm = parsed
        next.bpmUserEdited = true
      }
    }
  }
  if (input.key !== undefined) {
    const trimmed = input.key?.trim() ?? ""
    if (trimmed === "") {
      next.musicalKey = null
      next.keyUserEdited = true
    } else {
      const parsed = parseKey(trimmed)
      if (parsed) {
        next.musicalKey = parsed.camelot
        next.keyUserEdited = true
      }
    }
  }
  return next
}

export const libraryDraftFromTrack = (track: TrackRecord): { bpm: string; key: string } => ({
  bpm: formatBpm(track.bpm),
  key: track.musicalKey ?? "",
})

/** After a rebuild into a staging cache, copy user BPM/key edits from the live index. */
export const preserveUserLibraryEdits = (next: TrackRecord, previous?: LibraryFields): TrackRecord => {
  if (!previous) return next
  return {
    ...next,
    bpm: previous.bpmUserEdited ? (previous.bpm ?? null) : next.bpm,
    musicalKey: previous.keyUserEdited ? (previous.musicalKey ?? null) : next.musicalKey,
    bpmUserEdited: previous.bpmUserEdited ?? false,
    keyUserEdited: previous.keyUserEdited ?? false,
  }
}
