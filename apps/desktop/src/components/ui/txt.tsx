import type { StyleDesc } from "@gpuix/react"
import type { ReactNode } from "react"

import { passthrough } from "../../hit.ts"
import { color, type } from "../../theme.ts"

export type Tone =
  | "foreground"
  | "text"
  | "muted"
  | "secondary"
  | "tertiary"
  | "primary"
  | "accent"
  | "onPrimary"
  | "onAccent"
  | "inverse"
  | "destructive"

export type TypeSize = keyof typeof type.size
export type TypeWeight = keyof typeof type.weight

const TONE: Record<Tone, string> = {
  foreground: color.foreground,
  text: color.foreground,
  muted: color.mutedForeground,
  secondary: color.mutedForeground,
  tertiary: color.mutedForeground,
  primary: color.primary,
  accent: color.primary,
  onPrimary: color.primaryForeground,
  onAccent: color.primaryForeground,
  inverse: color.invertForeground,
  destructive: color.destructive,
}

export function Txt({
  children,
  tone = "foreground",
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
  mono?: boolean
  style?: StyleDesc
}) {
  return (
    <text
      style={{
        ...passthrough,
        color: TONE[tone],
        fontSize: type.size[size],
        fontFamily: mono ? type.mono : type.family,
        fontWeight: type.weight[weight],
        ...(truncate ? { minWidth: 0, whiteSpace: "nowrap", textOverflow: "ellipsis" } : {}),
        ...style,
      }}
    >
      {children}
    </text>
  )
}
