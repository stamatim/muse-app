import { measure, stroke } from "./theme.ts"

export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 360
export const INSPECTOR_MIN = 260
export const INSPECTOR_MAX = 480
/** Divider plus resize handle between the sidebar and the main column. */
export const SIDEBAR_EDGE = stroke.hairline + measure.resize

export const clampPane = (width: number, min: number, max: number): number => {
  if (!Number.isFinite(width)) return min
  return Math.min(max, Math.max(min, Math.round(width)))
}

/** `invert` is true when dragging the inspector (handle is on the left edge). */
export const applyResize = (
  startWidth: number,
  deltaX: number,
  min: number,
  max: number,
  invert = false,
): number => clampPane(startWidth + (invert ? -deltaX : deltaX), min, max)

export const resolveSidebarWidth = (stored?: number | null): number =>
  stored == null || !Number.isFinite(stored) ? measure.sidebar : clampPane(stored, SIDEBAR_MIN, SIDEBAR_MAX)

export const resolveInspectorWidth = (stored?: number | null): number =>
  stored == null || !Number.isFinite(stored)
    ? measure.inspector
    : clampPane(stored, INSPECTOR_MIN, INSPECTOR_MAX)
