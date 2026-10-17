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

/** gpuix 0.7 returned `[x,y,width,height]`; 0.8 returns `{x,y,width,height}`. */
export type PaintedRect = number[] | { x: number; y: number; width: number; height: number }

export const asPaintedBox = (
  rect: PaintedRect | null | undefined,
): { x: number; y: number; width: number; height: number } | null => {
  if (!rect) return null
  if (Array.isArray(rect)) {
    if (rect.length < 4) return null
    const x = rect[0]
    const y = rect[1]
    const width = rect[2]
    const height = rect[3]
    if ([x, y, width, height].some((n) => n == null || !Number.isFinite(n))) return null
    return { x: x as number, y: y as number, width: width as number, height: height as number }
  }
  const { x, y, width, height } = rect
  if (![x, y, width, height].every((n) => Number.isFinite(n))) return null
  return { x, y, width, height }
}

export const parsePaintedBounds = (rect: PaintedRect | null | undefined): ScrubBounds | null => {
  const box = asPaintedBox(rect)
  if (!box || box.width < 8) return null
  return { left: box.x, width: box.width }
}

type BoundsReader = { getElementBounds?: (id: number) => PaintedRect | null }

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
