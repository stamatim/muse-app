import type { LibraryTrack } from "@muse/contract"

/** Lower case, without accents, so "cafe" finds "Café". */
const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** Each track with the text search looks in, folded once per Library rather than once per keystroke. */
export type LibraryIndex = readonly { readonly track: LibraryTrack; readonly text: string }[]

export const indexLibrary = (tracks: readonly LibraryTrack[]): LibraryIndex =>
  tracks.map((track) => ({
    track,
    // A track without a title shows its file's name, so that is what it is found by.
    text: fold(
      [track.title ?? track.fileName, track.artist, track.label, track.catalogNumber].filter(Boolean).join("\n"),
    ),
  }))

/** The tracks whose title, artist, label or catalog number hold every word typed, in Library order. */
export const searchLibrary = (index: LibraryIndex, text: string): readonly LibraryTrack[] => {
  const words = fold(text).split(/\s+/).filter(Boolean)
  if (words.length === 0) return index.map(({ track }) => track)
  return index.flatMap((row) => (words.every((word) => row.text.includes(word)) ? [row.track] : []))
}

/** Rows drawn either side of those in view, so a fast scroll never shows a gap. */
const OVERSCAN = 6

/** The rows a fixed-height list needs to draw, from `start` up to but not including `end`. */
export const windowOf = ({
  scrollTop,
  height,
  rowHeight,
  count,
}: {
  scrollTop: number
  height: number
  rowHeight: number
  count: number
}): { start: number; end: number } => {
  const top = Math.max(0, scrollTop)
  const start = Math.min(count, Math.max(0, Math.floor(top / rowHeight) - OVERSCAN))
  const end = Math.min(count, Math.ceil((top + height) / rowHeight) + OVERSCAN)
  return { start, end: Math.max(start, end) }
}
