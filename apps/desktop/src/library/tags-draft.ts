import { emptyTags, type TagDraft } from "./types.ts"

export { emptyTags, type TagDraft }

export const tagsFromTrack = (selected: {
  title?: string | null
  artist?: string | null
  albumArtist?: string | null
  album?: string | null
  date?: string | null
  trackNumber?: string | null
  genres?: string | null
  remixer?: string | null
  label?: string | null
}): TagDraft => ({
  title: selected.title ?? "",
  artist: selected.artist ?? "",
  albumArtist: selected.albumArtist ?? "",
  album: selected.album ?? "",
  date: selected.date ?? "",
  trackNumber: selected.trackNumber ?? "",
  genres: selected.genres ?? "",
  remixer: selected.remixer ?? "",
  label: selected.label ?? "",
})
