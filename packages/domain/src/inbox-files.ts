import { type Source, SOURCES } from "@muse/contract"

import { isAudioFile } from "./audio.ts"

/** Syncthing names these itself: `name.sync-conflict-<date>-<time>-<device>.ext`. */
const CONFLICT_COPY = /\.sync-conflict-\d{8}-\d{6}(-[A-Z0-9]{7})?(\.|$)/i

const CONFLICT_PART = /\.sync-conflict-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-([A-Z0-9]{7}))?(?=\.|$)/i

export const isConflictCopy = (name: string): boolean => CONFLICT_COPY.test(name)

/** What a conflict copy's name says: the original's name, when Syncthing made it, and on which device's account. */
export const conflictName = (
  name: string,
): { readonly original: string; readonly savedAt: string; readonly device: string | null } | null => {
  const found = CONFLICT_PART.exec(name)
  if (!found) return null
  const [part, year, month, day, hour, minute, second, device] = found
  const original = name.slice(0, found.index) + name.slice(found.index + part.length)
  // A name that is nothing but the stamp is no copy of anything.
  if (original === "" || original.startsWith(".")) return null
  return { original, savedAt: `${year}-${month}-${day} ${hour}:${minute}:${second}`, device: device ?? null }
}

/** Hidden files and folders (Syncthing's temp files and versions too) and Safari's download folders. */
const isIgnoredName = (name: string): boolean =>
  name.startsWith(".") || isConflictCopy(name) || /\.download$/i.test(name)

/** Whether any part of an Inbox-relative path rules it out, whatever the file turns out to be. */
export const isIgnoredPath = (parts: readonly string[]): boolean => parts.some(isIgnoredName)

export const isArrival = (parts: readonly string[]): boolean =>
  parts.length > 0 && !isIgnoredPath(parts) && isAudioFile(parts[parts.length - 1]!)

/** The Source whose subfolder an Inbox file is in. Null for a loose file or an unknown subfolder. */
export const sourceFromFolder = (parts: readonly string[]): Source | null => {
  const folder = parts[0]?.toLowerCase()
  return SOURCES.find((source) => source.toLowerCase() === folder) ?? null
}
