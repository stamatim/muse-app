import type { ReactNode } from "react"

import { space, TITLEBAR_CLEARANCE } from "../../theme.ts"

export function Page({
  children,
  maxWidth = 640,
}: {
  children: ReactNode
  maxWidth?: number
}) {
  return (
    <div
      style={{
        flexGrow: 1,
        overflow: "scroll",
        paddingTop: TITLEBAR_CLEARANCE + space[6],
        paddingLeft: space[8],
        paddingRight: space[8],
        paddingBottom: space[8],
        display: "flex",
        flexDirection: "column",
        gap: space[5],
        width: "100%",
        maxWidth,
      }}
    >
      {children}
    </div>
  )
}
