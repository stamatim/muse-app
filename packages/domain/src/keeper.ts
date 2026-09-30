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
