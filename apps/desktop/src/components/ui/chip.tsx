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

export type ChipVariant = "default" | "secondary" | "outline" | "ghost" | "destructive"
export type ChipSize = "xs" | "sm" | "default" | "lg"

const variants: Record<
  ChipVariant,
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
}

const sizes: Record<ChipSize, { height: number; paddingX: number; fontSize: number }> = {
  xs: { height: 20, paddingX: GAP.sm, fontSize: type.size.micro },
  sm: { height: measure.controlSm, paddingX: GAP.md, fontSize: type.size.caption },
  default: { height: measure.button, paddingX: 10, fontSize: type.size.body },
  lg: { height: measure.control, paddingX: 10, fontSize: type.size.body },
}

export function Chip({
  children,
  variant = "secondary",
  size = "xs",
  active,
  disabled,
  onClick,
  testId,
  label,
}: {
  children: ReactNode
  variant?: ChipVariant
  size?: ChipSize
  active?: boolean
  disabled?: boolean
  onClick?: () => void
  testId?: string
  label?: string
}) {
  const look = variants[active && variant === "ghost" ? "secondary" : variant]
  const box = sizes[size]
  const [focused, setFocused] = useState(false)
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const interactive = Boolean(onClick) && !disabled
  return (
    <div
      style={{
        height: box.height,
        minHeight: box.height,
        maxHeight: box.height,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...passthrough,
      }}
    >
      <Motion.div
        {...a11y({ role: interactive ? "button" : undefined, "aria-label": label })}
        testId={testId}
        tabIndex={interactive ? 0 : undefined}
        initial={false}
        animate={{
          height: innerSize(box.height, inset),
          opacity: pressOpacity(press.pressed, Boolean(disabled)),
        }}
        transition={pressTransition(reduced)}
        onFocus={() => {
          if (!interactive) return
          setFocused(true)
          setChromeFocused(true)
        }}
        onBlur={() => {
          setFocused(false)
          setChromeFocused(false)
        }}
        onKeyDown={(event) => {
          if (!interactive) return
          press.onKeyDown(event)
          if (isActivateKey(event.key ?? event.keyChar ?? "")) onClick?.()
        }}
        onKeyUp={press.onKeyUp}
        onMouseDown={interactive ? press.onMouseDown : undefined}
        onMouseUp={press.onMouseUp}
        onMouseLeave={press.onMouseLeave}
        onClick={interactive ? onClick : undefined}
        style={{
          ...(interactive ? hitBox : passthrough),
          paddingLeft: box.paddingX,
          paddingRight: box.paddingX,
          borderRadius: radius.full,
          backgroundColor: look.backgroundColor,
          borderWidth: look.borderWidth,
          borderColor: look.borderColor,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "default",
          ...focusBorder(focused),
          hover: disabled || !interactive ? undefined : { backgroundColor: look.hover },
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
          }}
        >
          {children}
        </text>
      </Motion.div>
    </div>
  )
}
