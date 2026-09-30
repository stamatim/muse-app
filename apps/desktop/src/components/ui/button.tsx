import type { ReactNode } from "react"

import { C, FONT } from "../../theme.ts"

type Variant = "default" | "destructive" | "outline"
type Size = "sm" | "md"

const variants: Record<Variant, { backgroundColor: string; color: string; borderWidth: number; borderColor: string }> = {
  default: { backgroundColor: C.accent, color: C.onAccent, borderWidth: 0, borderColor: "transparent" },
  destructive: { backgroundColor: C.danger, color: C.onAccent, borderWidth: 0, borderColor: "transparent" },
  outline: { backgroundColor: C.overlay, color: C.text, borderWidth: 1, borderColor: C.border },
}

const sizes: Record<Size, { height: number; paddingLeft: number; paddingRight: number; fontSize: number }> = {
  sm: { height: 28, paddingLeft: 10, paddingRight: 10, fontSize: 12 },
  md: { height: 32, paddingLeft: 12, paddingRight: 12, fontSize: 13 },
}

export function Button({
  children,
  onClick,
  variant = "default",
  size = "md",
  disabled,
}: {
  children: ReactNode
  onClick?: () => void
  variant?: Variant
  size?: Size
  disabled?: boolean
}) {
  const look = variants[variant]
  const box = sizes[size]
  return (
    <div
      onClick={disabled ? undefined : onClick}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        height: box.height,
        paddingLeft: box.paddingLeft,
        paddingRight: box.paddingRight,
        borderRadius: 8,
        backgroundColor: look.backgroundColor,
        borderWidth: look.borderWidth,
        borderColor: look.borderColor,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.4 : 1,
        hover: disabled ? undefined : { opacity: 0.9 },
      }}
    >
      <text style={{ color: look.color, fontSize: box.fontSize, fontFamily: FONT, fontWeight: 600 }}>
        {children}
      </text>
    </div>
  )
}
