const MIN_BPM = 20
const MAX_BPM = 400

/** Parse a tag or inspector BPM. Accepts `128`, `128.5`, `128 BPM`. */
export const parseBpm = (value: string | number | null | undefined): number | null => {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= MIN_BPM && value <= MAX_BPM ? value : null
  }
  if (value == null) return null
  const trimmed = value.trim().replace(/,/g, ".").replace(/bpm$/i, "").trim()
  if (!trimmed) return null
  const parsed = Number.parseFloat(trimmed)
  if (!Number.isFinite(parsed) || parsed < MIN_BPM || parsed > MAX_BPM) return null
  return parsed
}

/** Whole numbers stay `128`; fractions show one decimal. */
export const formatBpm = (value: number | null | undefined): string => {
  if (value == null || !Number.isFinite(value)) return ""
  const rounded = Math.round(value * 10) / 10
  return Math.abs(rounded - Math.round(rounded)) < 0.05 ? String(Math.round(rounded)) : rounded.toFixed(1)
}
