import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import { isActivateKey } from "../../a11y.ts"
import type { IconName } from "../../icons.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { innerSize, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "../../press-paint.ts"
import { color, measure, radius } from "../../theme.ts"
import { usePress } from "../../use-press.ts"
import { Icon } from "./icon.tsx"

export type IconButtonSize = "sm" | "md" | "lg"

const boxes: Record<IconButtonSize, { box: number; icon: number }> = {
  sm: { box: measure.iconSm, icon: 14 },
  md: { box: measure.icon, icon: 16 },
  lg: { box: measure.play, icon: 16 },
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
  tone?: "ghost" | "accent" | "muted" | "active"
  disabled?: boolean
  expanded?: boolean
  selected?: boolean
}) {
  const box = boxes[size]
  const fill =
    tone === "accent" ? color.accent : tone === "muted" ? color.overlay : tone === "active" ? color.overlayStrong : "transparent"
  const iconColor = tone === "accent" ? color.onAccent : tone === "active" ? color.accent : color.secondary
  const [focused, setFocused] = useState(false)
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const painted = innerSize(box.box, inset)
  return (
    <div
      testId={label}
      role="button"
      aria-label={label}
      aria-expanded={expanded}
      aria-selected={selected}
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
        width: box.box,
        height: box.box,
        minWidth: box.box,
        minHeight: box.box,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        ...focusBorder(focused),
      }}
    >
      <Motion.div
        initial={false}
        animate={{
          width: painted,
          height: painted,
          opacity: pressOpacity(press.pressed, Boolean(disabled)),
        }}
        transition={pressTransition(reduced)}
        style={{
          borderRadius: radius.full,
          backgroundColor: fill,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          hover: disabled ? undefined : { backgroundColor: tone === "accent" ? color.accent : color.overlay },
        }}
      >
        <Icon name={name} color={iconColor} size={box.icon} />
      </Motion.div>
    </div>
  )
}
