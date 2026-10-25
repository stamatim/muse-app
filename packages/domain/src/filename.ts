import { basename, dirname, extname, join } from "node:path"

export const DEFAULT_PATTERN = "{artist} - {title}"

// Filenames cannot contain C0 controls; the range is the point of this check.
// oxlint-disable-next-line eslint/no-control-regex
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/g

export const sanitizeFilename = (name: string): string =>
  name
    .replace(ILLEGAL, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim() || "untitled"

export const formatFilename = (
  pattern: string,
  tags: { artist?: string | null; title?: string | null },
  ext: string,
): string | null => {
  const artist = tags.artist?.trim()
  const title = tags.title?.trim()
  if (!artist || !title) return null
  const rendered = pattern.replaceAll("{artist}", artist).replaceAll("{title}", title)
  const safe = sanitizeFilename(rendered)
  const cleanExt = ext.replace(/^\./, "").toLowerCase()
  return `${safe}.${cleanExt}`
}

export const nextAvailableName = (directory: string, filename: string, exists: (path: string) => boolean): string => {
  const target = join(directory, filename)
  if (!exists(target)) return target
  const ext = extname(filename)
  const stem = basename(filename, ext)
  for (let n = 2; n < 1000; n++) {
    const candidate = join(directory, `${stem} (${n})${ext}`)
    if (!exists(candidate)) return candidate
  }
  return join(directory, `${stem} (${Date.now()})${ext}`)
}

export const inSameDirectory = (from: string, to: string): boolean => dirname(from) === dirname(to)
