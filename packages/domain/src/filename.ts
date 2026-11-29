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

/** Stands in for a character a filename can't hold. */
const SUBSTITUTE = "_"

/** Room for the extension, Syncthing's temp-name decoration and a ` (2)`, within the 255 bytes a name may take. */
const MAX_STEM_BYTES = 200

const FEATURING = /\s+[([]?(?:feat\.?|ft\.?|featuring)\s+/i

/** Every credited artist, in order: `A feat. B; C` is A, B and C. `&`, `x` and `/` can be part of one name, so they stay. */
export const splitArtists = (artist: string): string[] =>
  artist
    // ID3v2.4 separates several artists with a NUL.
    // oxlint-disable-next-line eslint/no-control-regex
    .split(/;|\u0000|, | \/ /)
    .flatMap((part) => part.split(FEATURING).map((name, i) => (i > 0 ? name.replace(/[)\]]\s*$/, "") : name)))
    .map((name) => name.trim())
    .filter((name, i, all) => name !== "" && all.indexOf(name) === i)

const fitBytes = (text: string, max: number): string => {
  let out = ""
  let used = 0
  for (const character of text) {
    used += Buffer.byteLength(character)
    if (used > max) return out.trimEnd()
    out += character
  }
  return out
}

/** The Library filename, `{artists} - {title}.{ext}`. Null without an artist and a title. */
export const libraryFilename = (
  tags: { readonly artist: string | null; readonly title: string | null },
  ext: string,
): string | null => {
  const artists = splitArtists(tags.artist ?? "").join(", ")
  const title = tags.title?.trim()
  if (!artists || !title) return null
  const stem = `${artists} - ${title}`
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(ILLEGAL, SUBSTITUTE)
    // A leading dot would hide the file.
    .replace(/^\./, SUBSTITUTE)
  return `${fitBytes(stem, MAX_STEM_BYTES)}.${ext.replace(/^\./, "").toLowerCase()}`
}
