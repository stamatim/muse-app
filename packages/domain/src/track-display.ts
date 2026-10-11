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

export const formatSource = (source: string | null | undefined): string => {
  if (!source) return ""
  if (source === "ytdlp") return "yt-dlp"
  if (source === "manual") return "manual"
  if (source === "unknown") return ""
  return source
}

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
    track.processed ? null : track.room === "inbox" ? null : "inbox",
  ]
  return bits.filter((bit): bit is string => Boolean(bit)).join(" · ")
}
