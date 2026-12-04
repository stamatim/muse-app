const MIMES: Readonly<Record<string, string>> = {
  wav: "audio/wav",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  aifc: "audio/aiff",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
}

/** What the webview is told a file is. Empty lets it look for itself. */
export const audioMime = (path: string): string => {
  const name = path.split("/").at(-1) ?? ""
  const dot = name.lastIndexOf(".")
  return dot < 0 ? "" : (MIMES[name.slice(dot + 1).toLowerCase()] ?? "")
}

/** Where a step from `now` lands, inside the track. Nowhere while its length isn't known. */
export const seekTo = (now: number, by: number, length: number): number =>
  Number.isFinite(length) ? Math.min(length, Math.max(0, now + by)) : now

/** `m:ss`, as a scrub bar shows it. */
export const clock = (seconds: number): string => {
  if (!Number.isFinite(seconds)) return "–:––"
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}
