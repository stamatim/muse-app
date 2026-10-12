import type { StyleDesc } from "@gpuix/react"
import type { ReactNode } from "react"

import { containerStyle, type ScreenKind } from "../../layout.ts"

export function Container({
  children,
  kind = "page",
  maxWidth,
  titlebar,
  testId,
  style,
}: {
  children?: ReactNode
  kind?: ScreenKind
  maxWidth?: number
  titlebar?: boolean
  testId?: string
  style?: StyleDesc
}) {
  return (
    <div testId={testId} style={{ ...containerStyle({ kind, maxWidth, titlebar }), ...style }}>
      {children}
    </div>
  )
}
