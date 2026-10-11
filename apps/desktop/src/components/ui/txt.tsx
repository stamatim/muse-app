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
  style,
}: {
  children: ReactNode
  tone?: Tone
  size?: TypeSize
  weight?: TypeWeight
  style?: StyleDesc
}) {
  return (
    <text
      style={{
        color: color[tone],
        fontSize: type.size[size],
        fontFamily: type.family,
        fontWeight: type.weight[weight],
        ...style,
      }}
    >
      {children}
    </text>
  )
}
