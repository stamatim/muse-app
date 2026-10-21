/** Shared layout tokens. Spacing is the existing 4px `space` scale. */

import { space, TITLEBAR_CLEARANCE } from "./theme.ts"

export type GapToken = "none" | "xs" | "sm" | "md" | "lg" | "xl" | "2xl"
export type AlignToken = "start" | "center" | "end" | "stretch"
export type JustifyToken = "start" | "center" | "end" | "between" | "around"
export type StackDirection = "row" | "column"
export type ScreenKind = "page" | "pane" | "section" | "compact" | "chrome"

/** Named gaps → `space` steps. */
export const GAP: Record<GapToken, number> = {
  none: space[0],
  xs: space[1],
  sm: space[2],
  md: space[3],
  lg: space[4],
  xl: space[5],
  "2xl": space[6],
}

/**
 * The main column's left and right spine: pane header, track table, player toolbar and
 * status bar all start their content this far from the pane edge (the `pane` container padding).
 */
export const EDGE_INSET = GAP.xl

export const ALIGN: Record<AlignToken, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
}

export const JUSTIFY: Record<JustifyToken, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  between: "space-between",
  around: "space-around",
}

export const resolveGap = (gap?: GapToken | number | null): number => {
  if (gap == null) return GAP.md
  if (typeof gap === "number") return Number.isFinite(gap) && gap >= 0 ? gap : 0
  return GAP[gap] ?? GAP.md
}

export const resolveAlign = (align?: AlignToken | null): string => ALIGN[align ?? "stretch"]
export const resolveJustify = (justify?: JustifyToken | null): string => JUSTIFY[justify ?? "start"]

export type StackStyleInput = {
  direction?: StackDirection
  gap?: GapToken | number
  align?: AlignToken
  justify?: JustifyToken
  wrap?: boolean
  grow?: boolean
}

export const stackStyle = ({
  direction = "column",
  gap = "md",
  align,
  justify,
  wrap,
  grow,
}: StackStyleInput = {}) => ({
  display: "flex" as const,
  flexDirection: direction,
  alignItems: resolveAlign(align ?? (direction === "row" ? "center" : "stretch")),
  justifyContent: resolveJustify(justify),
  gap: resolveGap(gap),
  ...(wrap ? { flexWrap: "wrap" as const } : {}),
  ...(grow ? { flexGrow: 1, minWidth: 0 } : {}),
  ...(grow && direction === "column" ? { minHeight: 0 } : {}),
})

export type ContainerStyleInput = {
  kind?: ScreenKind
  maxWidth?: number
  titlebar?: boolean
}

export const SCREEN: Record<
  ScreenKind,
  { paddingX: number; paddingTop: number; paddingBottom: number; gap: GapToken; maxWidth?: number; titlebar: boolean }
> = {
  page: {
    paddingX: space[8],
    paddingTop: space[6],
    paddingBottom: space[8],
    gap: "xl",
    maxWidth: 640,
    titlebar: true,
  },
  pane: {
    paddingX: space[5],
    paddingTop: space[3],
    paddingBottom: space[3],
    gap: "md",
    titlebar: true,
  },
  section: {
    paddingX: space[5],
    paddingTop: space[5],
    paddingBottom: space[5],
    gap: "lg",
    titlebar: false,
  },
  compact: {
    paddingX: space[3],
    paddingTop: space[3],
    paddingBottom: space[3],
    gap: "sm",
    titlebar: false,
  },
  chrome: {
    paddingX: space[4],
    paddingTop: space[2],
    paddingBottom: space[2],
    gap: "md",
    titlebar: false,
  },
}

export const containerStyle = ({ kind = "page", maxWidth, titlebar }: ContainerStyleInput = {}) => {
  const rule = SCREEN[kind]
  const bar = (titlebar ?? rule.titlebar) ? TITLEBAR_CLEARANCE : 0
  return {
    ...stackStyle({ direction: "column", gap: rule.gap, align: "stretch" }),
    width: "100%" as const,
    maxWidth: maxWidth ?? rule.maxWidth,
    paddingLeft: rule.paddingX,
    paddingRight: rule.paddingX,
    paddingTop: rule.paddingTop + bar,
    paddingBottom: rule.paddingBottom,
  }
}

/** Between groups is 2× the gap inside a group (`better-layout`). */
export const groupGap = (inside: GapToken | number): number => resolveGap(inside) * 2
