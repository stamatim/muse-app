import { motion as Motion } from "@gpuix/react"
import { useState, type ReactNode } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox, passthrough } from "../../hit.ts"
import { GAP } from "../../layout.ts"
import { innerSize, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "../../press-paint.ts"
import { color, fill, measure, radius, stroke, type } from "../../theme.ts"
import { usePress } from "../../use-press.ts"

type Variant = "default" | "secondary" | "destructive" | "outline" | "ghost" | "link"
type Size = "xs" | "sm" | "default" | "md" | "lg"

const variants: Record<
  Variant,
  { backgroundColor: string; color: string; borderWidth: number; borderColor: string; hover: string }
> = {
  default: {
    backgroundColor: color.primary,
    color: color.primaryForeground,
    borderWidth: 0,
    borderColor: "transparent",
    hover: fill.primaryHover,
  },
  secondary: {
    backgroundColor: color.secondary,
    color: color.secondaryForeground,
    borderWidth: 0,
    borderColor: "transparent",
    hover: fill.secondaryHover,
  },
  outline: {
    backgroundColor: fill.input,
    color: color.foreground,
    borderWidth: stroke.hairline,
    borderColor: color.border,
    hover: fill.inputHover,
  },
  ghost: {
    backgroundColor: "transparent",
    color: color.mutedForeground,
    borderWidth: 0,
    borderColor: "transparent",
    hover: color.muted,
  },
  destructive: {
    backgroundColor: fill.destructive,
    color: color.destructive,
    borderWidth: 0,
    borderColor: "transparent",
    hover: fill.destructiveHover,
  },
  link: {
    backgroundColor: "transparent",
    color: color.primary,
    borderWidth: 0,
    borderColor: "transparent",
    hover: color.accent,
  },
}

const sizes: Record<Size, { height: number; paddingX: number; fontSize: number; radius: number }> = {
  xs: { height: 24, paddingX: GAP.sm, fontSize: type.size.caption, radius: Math.min(radius.md, 8) },
  sm: { height: measure.controlSm, paddingX: 10, fontSize: type.size.caption, radius: Math.min(radius.md, 10) },
  default: { height: measure.button, paddingX: 10, fontSize: type.size.body, radius: radius.md },
  md: { height: measure.button, paddingX: 10, fontSize: type.size.body, radius: radius.md },
  lg: { height: measure.control, paddingX: 10, fontSize: type.size.bodyLg, radius: radius.md },
}

export function Button({
  children,
  onClick,
  variant = "default",
  size = "default",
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
        ...passthrough,
      }}
    >
      <Motion.div
        {...a11y({ role: "button", "aria-label": name })}
        testId={testId}
        tabIndex={disabled ? undefined : 0}
        initial={false}
        animate={{
          height: innerSize(box.height, inset),
          opacity: pressOpacity(press.pressed, Boolean(disabled)),
        }}
        transition={pressTransition(reduced)}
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
          if (isActivateKey(event.key ?? event.keyChar ?? "")) onClick?.()
        }}
        onKeyUp={press.onKeyUp}
        onMouseDown={disabled ? undefined : press.onMouseDown}
        onMouseUp={press.onMouseUp}
        onMouseLeave={press.onMouseLeave}
        onClick={disabled ? undefined : onClick}
        style={{
          ...hitBox,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          width: grow ? "100%" : undefined,
          paddingLeft: box.paddingX,
          paddingRight: box.paddingX,
          borderRadius: box.radius,
          backgroundColor: look.backgroundColor,
          borderWidth: look.borderWidth,
          borderColor: look.borderColor,
          overflow: "hidden",
          cursor: "default",
          ...focusBorder(focused),
          hover: disabled ? undefined : { backgroundColor: look.hover },
        }}
      >
        <text
          style={{
            ...passthrough,
            color: look.color,
            fontSize: box.fontSize,
            fontFamily: type.family,
            fontWeight: type.weight.medium,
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
