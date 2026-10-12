import { useState, type ReactNode } from "react"

import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { GAP } from "../../layout.ts"
import { color, measure, motion, radius, stroke, type } from "../../theme.ts"

type Variant = "default" | "destructive" | "outline" | "ghost"
type Size = "sm" | "md"

const variants: Record<
  Variant,
  { backgroundColor: string; color: string; borderWidth: number; borderColor: string }
> = {
  /** Inverse of ElevenLabs' black primary — white on this dark canvas. */
  default: {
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
  /** Quiet destructive — never a white fill pill. */
  destructive: {
    backgroundColor: "transparent",
    color: color.text,
    borderWidth: stroke.hairline,
    borderColor: color.borderStrong,
  },
}

const sizes: Record<Size, { height: number; paddingX: number; fontSize: number }> = {
  sm: { height: measure.controlSm, paddingX: GAP.md, fontSize: type.size.caption },
  md: { height: measure.control, paddingX: GAP.md, fontSize: type.size.bodyLg },
}

export function Button({
  children,
  onClick,
  variant = "default",
  size = "md",
  disabled,
  grow,
  testId,
}: {
  children: ReactNode
  onClick?: () => void
  variant?: Variant
  size?: Size
  disabled?: boolean
  /** Sit in a row of equal actions. */
  grow?: boolean
  testId?: string
}) {
  const look = variants[variant]
  const box = sizes[size]
  const [focused, setFocused] = useState(false)
  const ring = focusBorder(focused, look.borderColor)
  return (
    <div
      testId={testId}
      tabIndex={disabled ? undefined : 0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        if (disabled) return
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter") onClick?.()
      }}
      onClick={disabled ? undefined : onClick}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        height: box.height,
        minHeight: box.height,
        maxHeight: box.height,
        flexShrink: 0,
        flexGrow: grow ? 1 : 0,
        minWidth: grow ? 0 : undefined,
        paddingLeft: box.paddingX,
        paddingRight: box.paddingX,
        borderRadius: radius.md,
        backgroundColor: look.backgroundColor,
        borderWidth: look.borderWidth || ring.borderWidth,
        borderColor: ring.borderColor,
        overflow: "hidden",
        cursor: "default",
        opacity: disabled ? motion.disabledOpacity : 1,
        hover: disabled
          ? undefined
          : {
              opacity: motion.hoverOpacity,
              backgroundColor: variant === "ghost" || variant === "destructive" ? color.overlay : look.backgroundColor,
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
          whiteSpace: "nowrap",
          lineHeight: box.height,
        }}
      >
        {children}
      </text>
    </div>
  )
}
