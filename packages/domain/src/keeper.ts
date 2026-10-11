import { basename } from "node:path"

import type { ProbeSnapshot } from "./types.ts"

const LOSSLESS = new Set(["wav", "aiff", "flac", "alac"])

const present = (value: string | null | undefined): boolean => Boolean(value?.trim())

/** Keeper score: quality + metadata + art. Not “always keep the wav”. */
export const keeperScore = (probe: ProbeSnapshot): number => {
  const tags = probe.tags
  let score = 0
  if (present(tags.title)) score += 2
  if (present(tags.artist)) score += 2
  if (present(tags.albumArtist)) score += 1
  if (present(tags.album)) score += 1
  if (present(tags.date)) score += 0.5
  if (present(tags.genres)) score += 0.5
  if (present(tags.remixer)) score += 1
  if (present(tags.label)) score += 1
  if (tags.hasCover) score += 3
  if (LOSSLESS.has(probe.format) || /flac|pcm|alac|aiff/.test(probe.codec)) score += 2
  score += Math.min(probe.sampleRate / 48_000, 2)
  score += Math.min(probe.bitsPerSample / 16, 2)
  score += Math.min(probe.durationSecs / 60, 1)
  return score
}

const tagReasons = (keep: ProbeSnapshot, drop: ProbeSnapshot): string[] => {
  const reasons: string[] = []
  const keepTags = keep.tags
  const dropTags = drop.tags
  if (keepTags.hasCover && !dropTags.hasCover) reasons.push("has cover art")
  if (present(keepTags.title) && !present(dropTags.title)) reasons.push("has a title")
  if (present(keepTags.artist) && !present(dropTags.artist)) reasons.push("has an artist")
  if (present(keepTags.album) && !present(dropTags.album)) reasons.push("has an album")
  if ((keep.sampleRate || 0) > (drop.sampleRate || 0)) reasons.push("higher sample rate")
  if ((keep.bitsPerSample || 0) > (drop.bitsPerSample || 0)) reasons.push("higher bit depth")
  if (LOSSLESS.has(keep.format) && !LOSSLESS.has(drop.format)) reasons.push("lossless encode")
  return reasons
}

/** One sentence: which file was kept, and the score reasons that decided it. */
export const explainKeeper = (keep: ProbeSnapshot, drop: ProbeSnapshot): string => {
  const keepScore = keeperScore(keep)
  const dropScore = keeperScore(drop)
  const reasons = tagReasons(keep, drop)
  const why = reasons.length ? reasons.join(", ") : "higher overall keeper score"
  return `Kept ${basename(keep.path)} (${keep.format}, ${keepScore.toFixed(1)}) over ${basename(drop.path)} (${drop.format}, ${dropScore.toFixed(1)}): ${why}.`
}
