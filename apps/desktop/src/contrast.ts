/** WCAG 2.2 contrast from declared `#RRGGBB` tokens. Measure, do not estimate. */

const hexPair = (hex: string, index: number): number => {
  const raw = hex.startsWith("#") ? hex.slice(1) : hex
  const pair = raw.length === 3 ? `${raw[index]}${raw[index]}` : raw.slice(index * 2, index * 2 + 2)
  return Number.parseInt(pair, 16)
}

const linearize = (channel: number): number => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export const relativeLuminance = (hex: string): number => {
  const r = linearize(hexPair(hex, 0))
  const g = linearize(hexPair(hex, 1))
  const b = linearize(hexPair(hex, 2))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const contrastRatio = (foreground: string, background: string): number => {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  const hi = Math.max(a, b)
  const lo = Math.min(a, b)
  return (hi + 0.05) / (lo + 0.05)
}

export const AA_TEXT = 4.5
export const AA_LARGE = 3
export const AA_UI = 3

export const passesAaText = (foreground: string, background: string): boolean =>
  contrastRatio(foreground, background) + 1e-9 >= AA_TEXT

export const passesAaUi = (foreground: string, background: string): boolean =>
  contrastRatio(foreground, background) + 1e-9 >= AA_UI
