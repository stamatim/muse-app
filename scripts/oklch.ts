/** OKLCH → sRGB hex. Used when a snapshot has no published hex fallback. */

export type Oklch = { l: number; c: number; h: number }

export const parseOklch = (value: string): Oklch | null => {
  const match = value.trim().match(/^oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?\s*\)$/i)
  if (!match) return null
  return { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) }
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

const srgbEncode = (channel: number): number => {
  const x = clamp01(channel)
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
}

const toByte = (channel: number): number => Math.round(clamp01(srgbEncode(channel)) * 255)

const hexByte = (value: number): string => value.toString(16).padStart(2, "0")

export const oklchToHex = (l: number, c: number, h: number): string => {
  const hr = (h * Math.PI) / 180
  const a = c * Math.cos(hr)
  const b = c * Math.sin(hr)
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b
  const L = l_ ** 3
  const M = m_ ** 3
  const S = s_ ** 3
  const r = 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S
  const g = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S
  const bl = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S
  return `#${hexByte(toByte(r))}${hexByte(toByte(g))}${hexByte(toByte(bl))}`
}

export const normalizeHex = (value: string): string => {
  const raw = value.trim()
  if (!raw.startsWith("#")) throw new Error(`expected hex, got ${value}`)
  const body = raw.slice(1)
  if (body.length === 3) {
    return `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`.toLowerCase()
  }
  if (body.length === 6 || body.length === 8) return `#${body}`.toLowerCase()
  throw new Error(`unsupported hex ${value}`)
}

export const cssColorToHex = (value: string): string => {
  const trimmed = value.trim()
  if (trimmed.startsWith("#")) return normalizeHex(trimmed)
  const oklch = parseOklch(trimmed)
  if (oklch) return oklchToHex(oklch.l, oklch.c, oklch.h)
  throw new Error(`unsupported CSS color: ${value}`)
}

export const parseMs = (value: string): number | null => {
  const match = value.trim().match(/^([0-9.]+)ms$/)
  if (!match) return null
  return Number(match[1])
}

export const parseRem = (value: string): number | null => {
  const match = value.trim().match(/^([0-9.]+)rem$/)
  if (!match) return null
  return Number(match[1])
}
