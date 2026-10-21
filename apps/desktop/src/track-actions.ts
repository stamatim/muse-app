import { trackTitle, type Room, type TrackRecord } from "@muse/domain"

import { recoverStatus } from "./empty-copy.ts"

export type TrackActionId =
  | "play"
  | "play-next"
  | "add-queue"
  | "reveal"
  | "copy-path"
  | "identify"
  | "process"
  | "dj-on"
  | "dj-off"
  | "cold"
  | "trash"

export type TrackAction = {
  id: TrackActionId
  label: string
  enabled: boolean
}

const any = (tracks: readonly TrackRecord[], pred: (track: TrackRecord) => boolean): boolean =>
  tracks.some(pred)

export const actionsForTracks = (tracks: readonly TrackRecord[]): TrackAction[] => {
  if (tracks.length === 0) return []
  const one = tracks.length === 1
  const first = tracks[0]!
  return [
    { id: "play", label: "Play", enabled: one && first.playable },
    { id: "play-next", label: one ? "Play next" : "Play next", enabled: any(tracks, (track) => track.playable) },
    { id: "add-queue", label: one ? "Add to queue" : "Add to queue", enabled: any(tracks, (track) => track.playable) },
    { id: "reveal", label: "Reveal in Finder", enabled: one },
    { id: "copy-path", label: "Copy path", enabled: one },
    { id: "identify", label: one ? "Identify" : "Identify selected", enabled: true },
    {
      id: "process",
      label: one ? "Mark processed" : "Mark processed",
      enabled: any(tracks, (track) => track.playable && !track.processed && track.room === "inbox"),
    },
    {
      id: "dj-on",
      label: "Add to DJ library",
      enabled: any(tracks, (track) => track.processed && track.room !== "dj"),
    },
    {
      id: "dj-off",
      label: "Remove from DJ library",
      enabled: any(tracks, (track) => track.room === "dj"),
    },
    {
      id: "cold",
      label: "Move to cold storage",
      enabled: any(tracks, (track) => track.room !== "cold"),
    },
    { id: "trash", label: one ? "Move to Trash…" : "Move to Trash…", enabled: true },
  ]
}

export const selectionSummary = (count: number): string =>
  count === 1 ? "1 selected" : `${count} selected`

/** The confirm title names the action and the object, so it is answerable without the body. */
export const bulkTrashTitle = (count: number, name?: string): string =>
  count === 1 ? (name ? `Move “${name}” to Trash?` : "Move this file to Trash?") : `Move ${count} files to Trash?`

export const bulkTrashDetail = (count: number): string =>
  count === 1
    ? "It leaves the library and is not cold-stored. You can restore it from the Trash. Muse will not permanently delete it."
    : "They leave the library and are not cold-stored. You can restore them from the Trash. Muse will not permanently delete them."

/** `verb` is the past participle phrase ("Processed", "Moved to cold storage"). */
export const summarizeBulk = (verb: string, ok: number, fail: number): string => {
  const done = verb.charAt(0).toLowerCase() + verb.slice(1)
  const tracks = (count: number) => (count === 1 ? "1 track" : `${count} tracks`)
  if (ok === 0 && fail === 0) return "Nothing to change"
  if (fail === 0) return `${tracks(ok)} ${done}`
  if (ok === 0) return `${tracks(fail)} failed. Try again.`
  return `${tracks(ok)} ${done}, ${fail} failed`
}

/** First failure of a bulk run: which track, what broke, and what to do next. */
export const bulkFailureDetail = (track: TrackRecord | null, path: string, cause: unknown): string => {
  const name = track ? trackTitle(track) : path.split("/").at(-1) || path
  return `${name}: ${recoverStatus(cause instanceof Error ? cause.message : String(cause))}`
}

export const roomsForCold = (room: Room): boolean => room !== "cold"

export const ingestUrlLooksValid = (url: string): boolean => /^https?:\/\/\S+/i.test(url.trim())
