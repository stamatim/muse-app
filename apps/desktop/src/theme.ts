/** Muse theme. Values come from the Stamati design system; gpuix paints hex, not CSS. */

import { dsHex, dsMotionMs, dsRadiusRem } from "./theme.generated.ts"

/** Muse is a dark desktop app. Light tokens ship in `dsHex.light` for a later appearance switch. */
export const appearance = "dark" as const

const hex = dsHex[appearance]

/** 16px root, matching the design-system rem scale. */
const ROOT_PX = 16
const radiusBase = dsRadiusRem * ROOT_PX

export const color = {
  background: hex.background,
  foreground: hex.foreground,
  card: hex.card,
  cardForeground: hex["card-foreground"],
  popover: hex.popover,
  popoverForeground: hex["popover-foreground"],
  primary: hex.primary,
  primaryForeground: hex["primary-foreground"],
  /** Surface — hover/secondary fill. Not body text. */
  secondary: hex.secondary,
  secondaryForeground: hex["secondary-foreground"],
  /** Surface — muted band. Not body text. */
  muted: hex.muted,
  mutedForeground: hex["muted-foreground"],
  /** Surface — hover wash. Not a brand hue. */
  accent: hex.accent,
  accentForeground: hex["accent-foreground"],
  destructive: hex.destructive,
  borderSubtle: hex["border-subtle"],
  border: hex.border,
  borderStrong: hex["border-strong"],
  separator: hex.separator,
  input: hex.input,
  ring: hex.ring,
  sidebar: hex.sidebar,
  sidebarForeground: hex["sidebar-foreground"],
  sidebarPrimary: hex["sidebar-primary"],
  sidebarPrimaryForeground: hex["sidebar-primary-foreground"],
  sidebarAccent: hex["sidebar-accent"],
  sidebarAccentForeground: hex["sidebar-accent-foreground"],
  sidebarBorder: hex["sidebar-border"],
  sidebarRing: hex["sidebar-ring"],
  invert: hex.invert,
  invertForeground: hex["invert-foreground"],
  invertMutedForeground: hex["invert-muted-foreground"],
  chart: {
    1: hex["chart-1"],
    2: hex["chart-2"],
    3: hex["chart-3"],
    4: hex["chart-4"],
    5: hex["chart-5"],
  },
  tag: {
    success: hex["tag-success"],
    warning: hex["tag-warning"],
    error: hex["tag-error"],
    light: hex["tag-light"],
    medium: hex["tag-medium"],
    heavy: hex["tag-heavy"],
    soft: hex["tag-soft"],
    rigid: hex["tag-rigid"],
    selection: hex["tag-selection"],
    nudge: hex["tag-nudge"],
    buzz: hex["tag-buzz"],
  },

  /** @deprecated Role aliases for screens that still use the old Muse names. */
  canvas: hex.background,
  text: hex.foreground,
  raised: hex.card,
  overlay: hex.accent,
  overlayStrong: hex.secondary,
  divider: hex.separator,
  tertiary: hex["muted-foreground"],
  inverse: hex["primary-foreground"],
  stripe: hex.muted,
  rowSelected: hex.accent,
  onAccent: hex["primary-foreground"],
  onPrimary: hex["primary-foreground"],
  white: hex.foreground,
  black: hex.background,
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
    bodyLg: 14,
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
  sm: Math.round(radiusBase * 0.6),
  md: Math.round(radiusBase * 0.8),
  lg: Math.round(radiusBase),
  xl: Math.round(radiusBase * 1.4),
  "2xl": Math.round(radiusBase * 1.8),
  "3xl": Math.round(radiusBase * 2.2),
  "4xl": Math.round(radiusBase * 2.6),
  full: 999,
} as const

export const stroke = {
  hairline: 1,
} as const

export const motion = {
  duration: dsMotionMs.sidebarRevealOpen / 1000,
  pressDuration: 0.14,
  enterDuration: 0.16,
  exitDuration: 0.12,
  ease: "easeOut" as const,
  hoverOpacity: 0.88,
  activeOpacity: 0.76,
  disabledOpacity: 0.5,
  buttonMs: 150,
  sidebarRevealOpen: dsMotionMs.sidebarRevealOpen,
  sidebarRevealClose: dsMotionMs.sidebarRevealClose,
}

export const measure = {
  /** Dense toolbar chips and compact icon hits. DS `sm` / `icon-sm` = 32. */
  controlSm: 32,
  /** Fields, `lg` buttons, and the desktop hit floor (~40). */
  control: 40,
  button: 36,
  /** Default / md button and chip horizontal pad (DS `px-2.5`). */
  buttonPad: 10,
  iconXs: 24,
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
  seek: 10,
  fileWave: 36,
  durationCol: 56,
  bpmCol: 48,
  keyCol: 48,
  seekTime: 52,
  /** The scrub track never collapses below this; narrower chrome gives way first. */
  seekTrackMin: 120,
  playhead: 2,
  badgeCol: 108,
  visualizer: 96,
  visMini: 56,
  visMiniH: 20,
  nowPlaying: 168,
  palette: 480,
  paletteTop: 72,
  paletteMax: 420,
  resize: 6,
  toast: 320,
  toastOffset: 16,
  menu: 220,
  menuMax: 320,
  queueMax: 240,
  /** Slim chrome: switch track, tooltip chip. */
  slim: 18,
  switchThumb: 14,
  /** Segmented track inner pad (design-language: 3px). */
  segmentPad: 3,
  chipXs: 20,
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

function hexChannel(hexColor: string, index: number): number {
  const raw = hexColor.startsWith("#") ? hexColor.slice(1) : hexColor
  const pair = raw.length === 3 ? `${raw[index]}${raw[index]}` : raw.slice(index * 2, index * 2 + 2)
  return Number.parseInt(pair, 16)
}

/** Mix two `#RRGGBB` colors. `t = 0` returns `a`. */
export function mixRgb(a: string, b: string, t: number): string {
  const p = clamp01(t)
  const mix = (index: number) =>
    Math.round(hexChannel(a, index) + (hexChannel(b, index) - hexChannel(a, index)) * p)
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0")
  return `#${toHex(mix(0))}${toHex(mix(1))}${toHex(mix(2))}`
}

/**
 * gpuix has no alpha. Approximate `color-mix` / `/n` fills the web registry uses.
 * `amount` is the share of `tint` over `surface`.
 */
export function wash(surface: string, tint: string, amount: number): string {
  return mixRgb(surface, tint, amount)
}

const raised = wash(color.card, color.foreground, 0.06)

export const fill = {
  primaryHover: wash(color.primary, color.background, 0.2),
  secondaryHover: wash(color.secondary, color.foreground, 0.08),
  destructive: wash(color.background, color.destructive, 0.2),
  destructiveHover: wash(color.background, color.destructive, 0.3),
  input: wash(color.background, color.input, 0.3),
  inputHover: wash(color.background, color.input, 0.5),
  /** Selected row. Chromatic — one emphasis in the list, not a second primary button. */
  selection: wash(color.background, color.sidebarPrimary, 0.22),
  /**
   * Popover / menu / toast above `--card`. `--popover` hex equals `--card`;
   * gpuix has no alpha, so a 6% foreground wash is the raised step.
   */
  raised,
  /**
   * Hover on a raised overlay. `--accent` is too close to `raised` to read
   * (secondary / muted / accent share a hex; raised is only a 6% step up).
   */
  raisedHover: wash(raised, color.foreground, 0.1),
  /** Idle list row. Solid so GPUI hit-tests it; matches the canvas. */
  rowIdle: color.background,
}

/** @deprecated Prefer `color` / `fill`. Kept so leftover `C.*` imports still compile. */
export const C = {
  canvas: color.canvas,
  sidebar: color.sidebar,
  raised: color.raised,
  overlay: color.overlay,
  overlayStrong: color.overlayStrong,
  border: color.border,
  sidebarBorder: color.sidebarBorder,
  text: color.text,
  secondary: color.mutedForeground,
  tertiary: color.mutedForeground,
  ghost: color.mutedForeground,
  accent: color.primary,
  accentDim: fill.selection,
  onAccent: color.onPrimary,
  danger: color.destructive,
  ok: color.tag.success,
} as const

/** Visualizer tone: muted → foreground, then primary at high energy. One hue family. */
export function visColor(intensity: number): string {
  const t = clamp01(intensity)
  const base = mixRgb(color.mutedForeground, color.foreground, 0.18 + t * 0.82)
  if (t < 0.62) return base
  return mixRgb(base, color.primary, (t - 0.62) / 0.38)
}
