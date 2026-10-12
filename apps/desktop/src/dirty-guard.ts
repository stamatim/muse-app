import { draftDirty } from "./empty-copy.ts"

export type DirtyChoice = "save" | "discard" | "stay"

export type PendingDirty = {
  fromPath: string
  title: string
}

export const leavingDirtyTrack = (
  dirty: boolean,
  fromPath: string | null,
  nextPath: string | null,
): boolean => Boolean(dirty && fromPath && fromPath !== nextPath)

export const requestDirtyConfirm = (fromPath: string, title: string): PendingDirty => ({
  fromPath,
  title,
})

export const dirtyConfirmTitle = (title: string): string => {
  const name = title.trim() || "this track"
  return `Save tags for “${name}”?`
}

export const dirtyConfirmDetail = (): string =>
  "Unsaved tags stay in this inspector. Save them, discard them, or keep editing."

/** Stay never proceeds. Save and discard both leave. */
export const decideDirty = (pending: PendingDirty | null, choice: DirtyChoice): boolean => {
  if (!pending) return false
  return choice === "save" || choice === "discard"
}

export const inspectorDraftDirty = (
  selected: {
    title?: string | null
    artist?: string | null
    albumArtist?: string | null
    album?: string | null
    date?: string | null
    trackNumber?: string | null
    genres?: string | null
    remixer?: string | null
    label?: string | null
    fields: Record<string, string>
  } | null,
  tags: Record<string, string>,
  fields: Record<string, string>,
  coverPath: string,
): boolean => {
  if (!selected) return false
  return (
    draftDirty(
      {
        title: selected.title ?? "",
        artist: selected.artist ?? "",
        albumArtist: selected.albumArtist ?? "",
        album: selected.album ?? "",
        date: selected.date ?? "",
        trackNumber: selected.trackNumber ?? "",
        genres: selected.genres ?? "",
        remixer: selected.remixer ?? "",
        label: selected.label ?? "",
      },
      tags,
    ) ||
    draftDirty(selected.fields, fields) ||
    Boolean(coverPath.trim())
  )
}
