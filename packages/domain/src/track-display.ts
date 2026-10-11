export const formatDuration = (secs: number): string => {
  if (!Number.isFinite(secs) || secs <= 0) return "—"
  const total = Math.round(secs)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${seconds.toString().padStart(2, "0")}`
}

export const formatSampleRate = (hz: number): string => {
  if (!hz) return ""
  const khz = hz / 1000
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`
}

/** Compact rate for badges: `44.1kHz`, not `44.1 kHz`. */
export const formatSampleRateCompact = (hz: number): string => {
  const labeled = formatSampleRate(hz)
  return labeled ? labeled.replace(" ", "") : ""
}

export const formatSource = (source: string | null | undefined): string => {
  if (!source) return ""
  if (source === "ytdlp") return "yt-dlp"
  if (source === "manual") return "manual"
  if (source === "unknown") return ""
  return source
}

export const formatQualityBadge = (track: {
  bitsPerSample?: number | null
  sampleRate?: number | null
  format?: string | null
}): string => {
  const bits =
    track.bitsPerSample && track.bitsPerSample > 0 ? `${track.bitsPerSample}-bit` : null
  const rate = formatSampleRateCompact(track.sampleRate ?? 0)
  if (bits && rate) return `${bits} ${rate}`
  if (rate) return rate
  const format = track.format?.trim()
  return format ? format.toUpperCase() : ""
}

export const trackTitle = (track: { title?: string | null; path: string }): string =>
  track.title?.trim() || track.path.split("/").at(-1) || "Untitled"

export const trackArtistLine = (track: { artist?: string | null }): string =>
  track.artist?.trim() || ""

export const trackMetaLine = (track: {
  artist?: string | null
  format: string
  sampleRate: number
  source?: string | null
  playable: boolean
  room: string
  processed: boolean
}): string => {
  const bits = [
    track.artist?.trim() || "Unknown artist",
    track.format || null,
    formatSampleRate(track.sampleRate) || null,
    formatSource(track.source) || null,
    track.playable ? null : "unplayable",
    track.room === "dj" ? "DJ" : null,
  ]
  return bits.filter((bit): bit is string => Boolean(bit)).join(" · ")
}
