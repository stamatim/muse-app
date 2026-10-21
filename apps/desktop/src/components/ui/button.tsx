import { motion as Motion } from "@gpuix/react"
import { useState, type ReactNode } from "react"

import { useChromeFocus } from "../../chrome-focus.ts"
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
  const chrome = useChromeFocus()
  const press = usePress(disabled)
  /** Tracked on the outer hit box: the painted layer opts out of hits, so it cannot hover itself. */
  const [hovered, setHovered] = useState(false)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  return (
    <div
      testId={testId}
      tabIndex={disabled ? undefined : 0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        if (disabled) return
        press.onKeyDown(event)
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter") onClick?.()
      }}
      onKeyUp={press.onKeyUp}
      onMouseDown={disabled ? undefined : press.onMouseDown}
      onMouseUp={press.onMouseUp}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false)
        press.onMouseLeave()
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
        cursor: "default",
        ...focusBorder(chrome.ring, "transparent", radius.md + stroke.hairline),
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
          backgroundColor:
            hovered && !disabled && (variant === "ghost" || variant === "destructive")
              ? color.overlay
              : look.backgroundColor,
          borderWidth: look.borderWidth,
          borderColor: look.borderColor,
          overflow: "hidden",
          // A painted child blocks hits to its clickable parent in gpuix. The outer div owns the click.
          pointerEvents: "none",
        }}
      >
        <text
          style={{
            color: look.color,
            fontSize: box.fontSize,
            fontFamily: type.family,
            // ElevenLabs UI buttons are `font-medium`; semibold read as shouting at this size.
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
