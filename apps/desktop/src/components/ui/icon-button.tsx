import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox, passthrough } from "../../hit.ts"
import type { IconName } from "../../icons.ts"
import { innerSize, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "../../press-paint.ts"
import { color, measure, radius } from "../../theme.ts"
import { usePress } from "../../use-press.ts"
import { Icon } from "./icon.tsx"

export type IconButtonSize = "xs" | "sm" | "md" | "lg"
export type IconButtonTone = "ghost" | "primary" | "accent" | "muted" | "active"

const boxes: Record<IconButtonSize, { box: number; icon: number; radius: number }> = {
  xs: { box: 24, icon: 12, radius: Math.min(radius.md, 8) },
  sm: { box: measure.iconSm, icon: 14, radius: Math.min(radius.md, 10) },
  md: { box: measure.icon, icon: 16, radius: radius.md },
  lg: { box: measure.play, icon: 16, radius: radius.md },
}

export function IconButton({
  name,
  label,
  onClick,
  size = "md",
  tone = "ghost",
  disabled,
  expanded,
  selected,
}: {
  name: IconName
  /** Accessible name. Also the automation testId. */
  label: string
  onClick?: () => void
  size?: IconButtonSize
  tone?: IconButtonTone
  disabled?: boolean
  expanded?: boolean
  selected?: boolean
}) {
  const box = boxes[size]
  const filled = tone === "primary" || tone === "accent"
  const fill = filled
    ? color.primary
    : tone === "muted"
      ? color.muted
      : tone === "active"
        ? color.secondary
        : "transparent"
  const iconColor = filled ? color.primaryForeground : tone === "active" ? color.foreground : color.mutedForeground
  const [focused, setFocused] = useState(false)
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const painted = innerSize(box.box, inset)
  return (
    <div
      style={{
        width: box.box,
        height: box.box,
        minWidth: box.box,
        minHeight: box.box,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...passthrough,
      }}
    >
      <Motion.div
        {...a11y({
          role: "button",
          "aria-label": label,
          "aria-expanded": expanded,
          "aria-selected": selected,
        })}
        testId={label}
        tabIndex={disabled ? undefined : 0}
        initial={false}
        animate={{
          width: painted,
          height: painted,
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
          borderRadius: box.radius,
          backgroundColor: fill,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "default",
          ...focusBorder(focused),
          hover: disabled ? undefined : { backgroundColor: filled ? color.primary : color.accent },
        }}
      >
        <Icon name={name} color={iconColor} size={box.icon} />
      </Motion.div>
    </div>
  )
}
