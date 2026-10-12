import { motion as Motion } from "@gpuix/react"
import { useState, type ReactNode } from "react"

import { isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { GAP } from "../../layout.ts"
import { innerSize, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "../../press-paint.ts"
import { color, measure, radius, stroke, type } from "../../theme.ts"
import { usePress } from "../../use-press.ts"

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
  label,
}: {
  children: ReactNode
  onClick?: () => void
  variant?: Variant
  size?: Size
  disabled?: boolean
  /** Sit in a row of equal actions. */
  grow?: boolean
  testId?: string
  /** Accessible name. Defaults to string children. */
  label?: string
}) {
  const look = variants[variant]
  const box = sizes[size]
  const [focused, setFocused] = useState(false)
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const name = label ?? (typeof children === "string" ? children : undefined)
  return (
    <div
      testId={testId}
      role="button"
      aria-label={name}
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
        press.onKeyDown(event)
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (isActivateKey(key)) onClick?.()
      }}
      onKeyUp={press.onKeyUp}
      onMouseDown={disabled ? undefined : press.onMouseDown}
      onMouseUp={press.onMouseUp}
      onMouseLeave={press.onMouseLeave}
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
        cursor: "default",
        ...focusBorder(focused),
      }}
    >
      <Motion.div
        initial={false}
        animate={{
          height: innerSize(box.height, inset),
          opacity: pressOpacity(press.pressed, Boolean(disabled)),
        }}
        transition={pressTransition(reduced)}
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          width: grow ? "100%" : undefined,
          paddingLeft: box.paddingX,
          paddingRight: box.paddingX,
          borderRadius: radius.md,
          backgroundColor: look.backgroundColor,
          borderWidth: look.borderWidth,
          borderColor: look.borderColor,
          overflow: "hidden",
          hover: disabled
            ? undefined
            : {
                backgroundColor: variant === "ghost" || variant === "destructive" ? color.overlay : look.backgroundColor,
              },
        }}
      >
        <text
          style={{
            color: look.color,
            fontSize: box.fontSize,
            fontFamily: type.family,
            fontWeight: type.weight.semibold,
            whiteSpace: "nowrap",
            lineHeight: innerSize(box.height, inset),
          }}
        >
          {children}
        </text>
      </Motion.div>
    </div>
  )
}
