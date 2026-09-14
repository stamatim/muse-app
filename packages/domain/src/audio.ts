import { extname } from "node:path"

import { AUDIO_EXTENSIONS } from "./types.ts"

export const isAudioFile = (path: string): boolean => {
  const ext = extname(path).replace(/^\./, "").toLowerCase()
  return AUDIO_EXTENSIONS.has(ext)
}

export const formatFromPath = (path: string): string => {
  const ext = extname(path).replace(/^\./, "").toLowerCase()
  if (ext === "mp4" || ext === "m4a" || ext === "aac") return "m4a"
  if (ext === "aif" || ext === "aiff" || ext === "aifc") return "aiff"
  if (ext === "opus" || ext === "ogg") return "ogg"
  return ext || "unknown"
}

export const extensionOf = (path: string): string =>
  extname(path).replace(/^\./, "").toLowerCase() || "wav"
