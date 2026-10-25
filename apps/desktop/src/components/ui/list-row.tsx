import type { StyleDesc } from "@gpuix/react"
import type { ReactNode } from "react"

import { a11y, type A11yRole } from "../../a11y.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox } from "../../hit.ts"
import { color, fill, measure, radius } from "../../theme.ts"

/** Selected wash wins. Focus is a ring, not the hover fill. */
export const rowPaint = (state: { selected?: boolean; focused?: boolean }) => ({
  fill: state.selected ? fill.selection : fill.rowIdle,
  hover: state.selected ? fill.selection : color.accent,
  ring: Boolean(state.focused),
})

export function ListRow({
  children,
  selected,
  focused,
  ring,
  height = measure.row,
  onClick,
  onAuxClick,
  testId,
  label,
  role = "option",
  style,
}: {
  children?: ReactNode
  selected?: boolean
  focused?: boolean
  /** Paint the focus ring. Defaults to `focused`; pass the keyboard-only value so a click shows just the fill. */
  ring?: boolean
  height?: number
  onClick?: (event: { modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean }; clickCount?: number }) => void
  onAuxClick?: (event: { isRightClick?: boolean; x?: number; y?: number }) => void
  testId?: string
  label?: string
  role?: A11yRole
  style?: StyleDesc
}) {
  const painted = rowPaint({ selected, focused })
  return (
    <div
      {...a11y({
        role,
        "aria-label": label,
        "aria-selected": selected,
      })}
      testId={testId}
      onClick={onClick}
      onAuxClick={onAuxClick}
      style={{
        ...hitBox,
        width: "100%",
        alignSelf: "stretch",
        height,
        minHeight: height,
        maxHeight: height,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        overflow: "hidden",
        flexShrink: 0,
        backgroundColor: painted.fill,
        borderRadius: radius.md,
        ...focusBorder(ring ?? painted.ring, "transparent", radius.md),
        hover: { backgroundColor: painted.hover },
        ...style,
      }}
    >
      {children}
    </div>
  )
}
