/** Design tokens for the gpuix UI. Dark, monochrome, one accent. */

export const ACCENT = "#007BFF"

export const color = {
  black: "#000000",
  white: "#FFFFFF",
  canvas: "#0A0A0A",
  sidebar: "#000000",
  raised: "#161616",
  overlay: "#FFFFFF14",
  overlayStrong: "#FFFFFF24",
  border: "#FFFFFF1F",
  borderStrong: "#FFFFFF33",
  /** Field and switch edges: 3:1 against `raised` (WCAG 1.4.11). */
  borderInput: "#FFFFFF54",
  divider: "#1A1A1A",
  text: "#F5F5F5",
  secondary: "#A3A3A3",
  /** 4.5:1 on every surface it is painted on, down to a focused row (`overlayStrong` on canvas). */
  tertiary: "#949494",
  muted: "#525252",
  inverse: "#000000",
  stripe: "#FFFFFF0A",
  rowSelected: "#FFFFFF14",
  /** On-state fill for toggling icon buttons (Shuffle, Repeat): 3:1 against `raised`, so state is not hue alone. */
  activeFill: "#FFFFFF54",
  accent: ACCENT,
  accentMuted: "#007BFF33",
  accentSubtle: "#007BFF1A",
  onAccent: "#FFFFFF",
} as const

/**
 * @deprecated Prefer `color`. Kept so existing screens can migrate incrementally.
 * Names map onto the monochrome + accent palette (no leftover terracotta).
 */
export const C = {
  canvas: color.canvas,
  sidebar: color.sidebar,
  raised: color.raised,
  overlay: color.overlay,
  overlayStrong: color.overlayStrong,
  border: color.border,
  sidebarBorder: color.divider,
  text: color.text,
  secondary: color.secondary,
  tertiary: color.tertiary,
  ghost: color.muted,
  accent: color.accent,
  accentDim: color.accentMuted,
  onAccent: color.onAccent,
  danger: color.white,
  ok: color.secondary,
} as const

export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const

export const type = {
  family: typeof process === "undefined" ? "IBM Plex Sans" : "Helvetica",
  /** Times and counts. gpuix has no tabular-nums; a mono face keeps columns still. */
  mono: typeof process === "undefined" ? "IBM Plex Mono" : "Menlo",
  size: {
    micro: 11,
    caption: 12,
    body: 13,
    bodyLg: 14, // standard control labels / buttons
    title: 16,
    heading: 20,
    display: 28,
  },
  weight: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
} as const

export const radius = {
  sm: 4,
  md: 8,
  lg: 12,
  full: 999,
} as const

export const stroke = {
  hairline: 1,
} as const

export const motion = {
  duration: 0.16,
  pressDuration: 0.14,
  enterDuration: 0.16,
  exitDuration: 0.12,
  ease: "easeOut" as const,
  hoverOpacity: 0.88,
  activeOpacity: 0.76,
  disabledOpacity: 0.38,
}

export const measure = {
  /** Dense toolbar chips and compact icon hits. */
  controlSm: 32,
  /** Standard text buttons and fields. ElevenLabs UI `h-9`. */
  control: 36,
  iconSm: 32,
  icon: 36,
  row: 48,
  thumb: 36,
  sidebar: 232,
  inspector: 320,
  inspectorRail: 48,
  play: 40,
  cover: 120,
  waveform: 22,
  waveformHit: 44,
  /** Visual height of the solid seek track. Hover does not change this. */
  seek: 10,
  /** Read-only full-file waveform in the expanded now-playing card. */
  fileWave: 36,
  durationCol: 56,
  seekTime: 52,
  /** The scrub track never collapses below this; narrower chrome gives way first. */
  seekTrackMin: 120,
  badgeCol: 108,
  visualizer: 96,
  visMini: 56,
  visMiniH: 20,
  nowPlaying: 168,
  palette: 480,
  paletteTop: 72,
  resize: 6,
  toast: 320,
  toastOffset: 16,
  menu: 220,
  /** Inner floating player pill. */
  player: 64,
  playerWrap: 8,
  playerCover: 32,
  playerTitle: 156,
  status: 36,
} as const

export const FONT = type.family
export const SIDEBAR_WIDTH = measure.sidebar
export const TITLEBAR_CLEARANCE =
  typeof process !== "undefined" && process.platform === "darwin" ? 86 : 20

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function hexChannel(hex: string, index: number): number {
  const raw = hex.startsWith("#") ? hex.slice(1) : hex
  const pair = raw.length === 3 ? `${raw[index]}${raw[index]}` : raw.slice(index * 2, index * 2 + 2)
  return Number.parseInt(pair, 16)
}

/** Mix two `#RRGGBB` colors. `t = 0` returns `a`. */
export function mixRgb(a: string, b: string, t: number): string {
  const p = clamp01(t)
  const mix = (index: number) =>
    Math.round(hexChannel(a, index) + (hexChannel(b, index) - hexChannel(a, index)) * p)
  const hex = (value: number) =>
    Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0").toUpperCase()
  return `#${hex(mix(0))}${hex(mix(1))}${hex(mix(2))}`
}

/** Visualizer tone: quiet gray → white, then accent at high energy. */
export function visColor(intensity: number): string {
  const t = clamp01(intensity)
  const base = mixRgb(color.muted, color.white, 0.18 + t * 0.82)
  if (t < 0.62) return base
  return mixRgb(base, color.accent, (t - 0.62) / 0.38)
}
