import type { ReactNode } from "react"

import { color, measure, motion, radius, space, stroke, type } from "../../theme.ts"

type Variant = "default" | "destructive" | "outline" | "ghost"
type Size = "sm" | "md"

const variants: Record<
  Variant,
  { backgroundColor: string; color: string; borderWidth: number; borderColor: string }
> = {
  default: {
    backgroundColor: color.accent,
    color: color.onAccent,
    borderWidth: 0,
    borderColor: "transparent",
  },
  destructive: {
    backgroundColor: color.white,
    color: color.inverse,
    borderWidth: 0,
    borderColor: "transparent",
  },
  outline: {
    backgroundColor: color.overlay,
    color: color.text,
    borderWidth: stroke.hairline,
    borderColor: color.border,
  },
  ghost: {
    backgroundColor: "transparent",
    color: color.secondary,
    borderWidth: 0,
    borderColor: "transparent",
  },
}

const sizes: Record<Size, { height: number; paddingX: number; fontSize: number }> = {
  sm: { height: measure.controlSm, paddingX: space[3], fontSize: type.size.caption },
  md: { height: measure.control, paddingX: space[3], fontSize: type.size.body },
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
        paddingLeft: box.paddingX,
        paddingRight: box.paddingX,
        borderRadius: radius.md,
        backgroundColor: look.backgroundColor,
        borderWidth: look.borderWidth,
        borderColor: look.borderColor,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? motion.disabledOpacity : 1,
        hover: disabled
          ? undefined
          : {
              opacity: motion.hoverOpacity,
              backgroundColor: variant === "ghost" ? color.overlay : look.backgroundColor,
            },
        active: disabled ? undefined : { opacity: motion.activeOpacity },
      }}
    >
      <text
        style={{
          color: look.color,
          fontSize: box.fontSize,
          fontFamily: type.family,
          fontWeight: type.weight.semibold,
        }}
      >
        {children}
      </text>
    </div>
  )
}
