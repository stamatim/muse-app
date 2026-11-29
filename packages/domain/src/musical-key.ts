/** Camelot wheel codes, e.g. `8A` (A minor) or `8B` (C major). */
export type CamelotKey = `${number}${"A" | "B"}`

export type KeyNotation = "camelot" | "musical"

export const DEFAULT_KEY_NOTATION: KeyNotation = "camelot"

export type ParsedKey = {
  /** Canonical Mixed in Key code without a leading zero (`8A`). */
  camelot: CamelotKey
  /** 0–23: 1A, 1B, … 12B. Cheap SQL-friendly order. */
  order: number
  pitchClass: number
  minor: boolean
}

const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1] as const
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10] as const

/** Mixed in Key spellings for each Camelot slot. */
const MUSICAL: Record<string, string> = {
  "1A": "Abm",
  "1B": "B",
  "2A": "Ebm",
  "2B": "F#",
  "3A": "Bbm",
  "3B": "Db",
  "4A": "Fm",
  "4B": "Ab",
  "5A": "Cm",
  "5B": "Eb",
  "6A": "Gm",
  "6B": "Bb",
  "7A": "Dm",
  "7B": "F",
  "8A": "Am",
  "8B": "C",
  "9A": "Em",
  "9B": "G",
  "10A": "Bm",
  "10B": "D",
  "11A": "F#m",
  "11B": "A",
  "12A": "Dbm",
  "12B": "E",
}

const PITCH: Record<string, number> = {
  c: 0,
  "c#": 1,
  db: 1,
  d: 2,
  "d#": 3,
  eb: 3,
  e: 4,
  "e#": 5,
  fb: 4,
  f: 5,
  "f#": 6,
  gb: 6,
  g: 7,
  "g#": 8,
  ab: 8,
  a: 9,
  "a#": 10,
  bb: 10,
  b: 11,
  cb: 11,
  h: 11,
}

const ACCIDENTAL: Record<string, string> = {
  "#": "#",
  "♯": "#",
  sharp: "#",
  b: "b",
  "♭": "b",
  flat: "b",
}

const fromCamelot = (n: number, minor: boolean): ParsedKey | null => {
  if (n < 1 || n > 12) return null
  const letter = minor ? "A" : "B"
  const camelot = `${n}${letter}` as CamelotKey
  return {
    camelot,
    order: (n - 1) * 2 + (minor ? 0 : 1),
    pitchClass: minor
      ? CAMELOT_MINOR.indexOf(n as (typeof CAMELOT_MINOR)[number])
      : CAMELOT_MAJOR.indexOf(n as (typeof CAMELOT_MAJOR)[number]),
    minor,
  }
}

const fromPitch = (pitchClass: number, minor: boolean): ParsedKey | null => {
  const n = minor ? CAMELOT_MINOR[pitchClass] : CAMELOT_MAJOR[pitchClass]
  return n == null ? null : fromCamelot(n, minor)
}

const collapse = (value: string): string => value.trim().replace(/\s+/g, " ")

const stripDecorations = (value: string): string =>
  collapse(value)
    .replace(/[|/·•]+/g, "/")
    .replace(/[()[\]]/g, " ")
    .trim()

const parseCamelotToken = (raw: string): ParsedKey | null => {
  const match = /^(?:0+)?([1-9]|1[0-2])\s*([ab])$/i.exec(raw.trim())
  if (!match) return null
  return fromCamelot(Number(match[1]), match[2]!.toLowerCase() === "a")
}

const parseOpenKeyToken = (raw: string): ParsedKey | null => {
  const match = /^(?:0+)?([1-9]|1[0-2])\s*([md])$/i.exec(raw.trim())
  if (!match) return null
  const open = Number(match[1])
  const camelot = ((open - 1 + 7) % 12) + 1
  return fromCamelot(camelot, match[2]!.toLowerCase() === "m")
}

const parseMusicalToken = (raw: string): ParsedKey | null => {
  const cleaned = raw
    .trim()
    .replace(/major/gi, "maj")
    .replace(/minor/gi, "min")
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
  const match =
    /^([a-gh])(?:\s*([#b♯♭]|sharp|flat))?(?:\s*(maj|min|m))?\s*$/i.exec(cleaned) ??
    /^([a-gh])([#b♯♭])?(maj|min|m)\s*$/i.exec(cleaned.replace(/\s+/g, ""))
  if (!match) return null
  const letter = match[1]!.toLowerCase()
  const acc = match[2] ? (ACCIDENTAL[match[2].toLowerCase()] ?? "") : ""
  const mode = (match[3] ?? "").toLowerCase()
  const pitch = PITCH[`${letter}${acc}`]
  if (pitch == null) return null
  const minor = mode === "min" || mode === "m"
  return fromPitch(pitch, minor)
}

const parseOne = (raw: string): ParsedKey | null =>
  parseCamelotToken(raw) ?? parseOpenKeyToken(raw) ?? parseMusicalToken(raw)

/** Normalize a tag spelling into one Camelot key. Unknown input is `null`. */
export const parseKey = (value: string | null | undefined): ParsedKey | null => {
  if (value == null) return null
  const prepared = stripDecorations(value)
  if (!prepared) return null
  const direct = parseOne(prepared)
  if (direct) return direct
  for (const part of prepared.split("/")) {
    const parsed = parseOne(part)
    if (parsed) return parsed
  }
  return null
}

export const camelotOf = (value: string | null | undefined): CamelotKey | null => parseKey(value)?.camelot ?? null

export const formatKey = (value: string | null | undefined, notation: KeyNotation = DEFAULT_KEY_NOTATION): string => {
  const parsed = parseKey(value)
  if (!parsed) return ""
  if (notation === "musical") return MUSICAL[parsed.camelot] ?? parsed.camelot
  return parsed.camelot
}

export const resolveKeyNotation = (value: string | null | undefined): KeyNotation =>
  value === "musical" ? "musical" : DEFAULT_KEY_NOTATION
