import type { ReactNode } from "react"

import { a11y } from "../../a11y.ts"
import { passthrough } from "../../hit.ts"
import { GAP } from "../../layout.ts"
import { color, measure, radius, type } from "../../theme.ts"

/** Hover chip. gpuix has no portal, transform, or arrow; position the parent. */
export function Tooltip({
  children,
  width,
  testId,
}: {
  children: ReactNode
  width?: number
  testId?: string
}) {
  return (
    <div
      {...a11y({ role: "tooltip" })}
      testId={testId}
      style={{
        width,
        height: measure.slim,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        borderRadius: radius.md,
        backgroundColor: color.foreground,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...passthrough,
      }}
    >
      <text
        style={{
          ...passthrough,
          color: color.background,
          fontSize: type.size.micro,
          fontFamily: type.mono,
          fontWeight: type.weight.medium,
        }}
      >
        {children}
      </text>
    </div>
  )
}
