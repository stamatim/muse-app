import type { MissingField, Source, TrackTags } from "@muse/contract"

import { COVER_MIN, type CoverProblem } from "./cover.ts"

/** What a decode found where the cover should be. */
export type CoverState = { readonly side: number } | CoverProblem | "none"

/** The tags that can be Required. */
export const REQUIRED_TAGS = ["title", "artist", "isrc", "label"] as const

const NEEDS_RELEASE_DATA: readonly Source[] = ["Beatport", "Downtify"]

const coverReason = (cover: CoverState): MissingField["reason"] | null => {
  if (cover === "none") return "missing"
  if (typeof cover === "string") return cover
  return cover.side < COVER_MIN ? "too small" : null
}

/** The Required fields a track still lacks (CONTEXT.md). Empty means it belongs in the Ready lane. */
export const missingFields = (source: Source, tags: TrackTags, cover: CoverState): MissingField[] => {
  const missing: MissingField[] = []
  const needText = (field: MissingField["field"], value: string | null) => {
    if (!value?.trim()) missing.push({ field, reason: "missing" })
  }
  needText("Title", tags.title)
  needText("Artist", tags.artist)
  const reason = coverReason(cover)
  if (reason) missing.push({ field: "Cover", reason })
  if (NEEDS_RELEASE_DATA.includes(source)) {
    needText("ISRC", tags.isrc)
    needText("Label", tags.label)
  }
  return missing
}
