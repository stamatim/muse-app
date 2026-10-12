/** Window-space box of the painted seek track. Same units as gpuix `event.x`. */
export type ScrubBounds = { left: number; width: number }

export type DragPhase = "idle" | "dragging"

export type DragState = {
  phase: DragPhase
  ratio: number | null
  lastSeekAt: number
}

export const SEEK_THROTTLE_MS = 50

/**
 * Kit / gpui-component slider math: `(pointer.x - bounds.left) / bounds.width`.
 * gpuix mouse events are window coordinates (logical px). Hardcoded chrome
 * insets cannot survive sidebar, inspector, floating pad, or resize.
 */
export const ratioFromPointer = (x: number, bounds: ScrubBounds): number => {
  if (!Number.isFinite(x) || bounds.width <= 0) return 0
  return Math.min(1, Math.max(0, (x - bounds.left) / bounds.width))
}

export const parsePaintedBounds = (rect: number[] | null | undefined): ScrubBounds | null => {
  if (!rect || rect.length < 4) return null
  const left = rect[0]
  const width = rect[2]
  if (left == null || width == null || !Number.isFinite(left) || !Number.isFinite(width) || width < 8) {
    return null
  }
  return { left, width }
}

type BoundsReader = { getElementBounds?: (id: number) => number[] | null }

export const paintedTrackBounds = (
  renderer: BoundsReader | null | undefined,
  id: number | undefined,
): ScrubBounds | null => {
  if (!renderer?.getElementBounds || id == null) return null
  return parsePaintedBounds(renderer.getElementBounds(id))
}

/**
 * Document the real shell: the player sits in the main column, so a sidebar
 * shifts it and the inspector (a sibling of the list, above the player) does
 * not. Prefer painted bounds at runtime; this exists for offset-layout tests.
 */
export const fallbackTrackBounds = (layout: {
  windowWidth: number
  sidebar: boolean
  inspector: boolean
  sidebarWidth: number
  inspectorWidth: number
  leftChrome: number
  rightChrome: number
}): ScrubBounds => {
  void layout.inspector
  void layout.inspectorWidth
  const left = (layout.sidebar ? layout.sidebarWidth : 0) + layout.leftChrome
  return { left, width: Math.max(8, layout.windowWidth - left - layout.rightChrome) }
}

export const beginDrag = (ratio: number, now: number): DragState => ({
  phase: "dragging",
  ratio,
  lastSeekAt: now,
})

export const moveDrag = (state: DragState, ratio: number, now: number, gap = SEEK_THROTTLE_MS): { state: DragState; seek: boolean } => {
  const seek = now - state.lastSeekAt >= gap
  return {
    state: { phase: "dragging", ratio, lastSeekAt: seek ? now : state.lastSeekAt },
    seek,
  }
}

export const endDrag = (state: DragState): { ratio: number | null; seek: boolean } => ({
  ratio: state.ratio,
  seek: state.phase === "dragging" && state.ratio != null,
})

export const displayRatio = (drag: number | null, hover: number | null, progress: number): number =>
  drag ?? hover ?? progress

export const ignorePlaybackTick = (phase: DragPhase): boolean => phase === "dragging"

export const tooltipLeft = (ratio: number, trackWidth: number, tooltipWidth: number): number => {
  const center = ratio * trackWidth
  return Math.min(Math.max(0, center - tooltipWidth / 2), Math.max(0, trackWidth - tooltipWidth))
}
