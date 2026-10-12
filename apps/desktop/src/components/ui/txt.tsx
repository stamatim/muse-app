import type { StyleDesc } from "@gpuix/react"
import type { ReactNode } from "react"

import { color, type } from "../../theme.ts"

export type Tone = "text" | "secondary" | "tertiary" | "muted" | "accent" | "onAccent" | "inverse"
export type TypeSize = keyof typeof type.size
export type TypeWeight = keyof typeof type.weight

export function Txt({
  children,
  tone = "text",
  size = "body",
  weight = "regular",
  truncate = false,
  mono = false,
  style,
}: {
  children: ReactNode
  tone?: Tone
  size?: TypeSize
  weight?: TypeWeight
  truncate?: boolean
  /** Changing times and counts. */
  mono?: boolean
  style?: StyleDesc
}) {
  return (
    <text
      style={{
        color: color[tone],
        fontSize: type.size[size],
        fontFamily: mono ? type.mono : type.family,
        fontWeight: type.weight[weight],
        ...(truncate
          ? { minWidth: 0, whiteSpace: "nowrap", textOverflow: "ellipsis" }
          : {}),
        ...style,
      }}
    >
      {children}
    </text>
  )
}
