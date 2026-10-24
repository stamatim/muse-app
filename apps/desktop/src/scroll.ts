/** One vertical scroller per pane. Nested `overflow: "scroll"` fights `virtual-list`. */

export const scrollY = {
  overflowY: "scroll" as const,
  minHeight: 0,
}

export const scrollYGrow = {
  ...scrollY,
  flexGrow: 1,
}

export const paneColumn = {
  display: "flex" as const,
  flexDirection: "column" as const,
  flexGrow: 1,
  minHeight: 0,
  minWidth: 0,
}

export const isScrollY = (style: { overflowY?: string; overflow?: string; minHeight?: number | string }): boolean =>
  style.overflowY === "scroll" && style.minHeight === 0

export const isBoundedScroller = (style: {
  overflowY?: string
  minHeight?: number | string
  maxHeight?: number | string
  flexGrow?: number
  height?: number | string
}): boolean => {
  if (style.overflowY !== "scroll") return false
  if (style.minHeight !== 0) return false
  return style.flexGrow === 1 || style.maxHeight != null || style.height != null
}
