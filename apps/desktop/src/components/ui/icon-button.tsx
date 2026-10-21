import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import type { IconName } from "../../icons.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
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
  square,
  disabled,
}: {
  name: IconName
  /** Accessible name. gpuix has no ARIA tree; also the automation testId. */
  label: string
  /** Pointer clicks pass the event (for anchoring a menu); Enter passes nothing. */
  onClick?: (event?: { x?: number; y?: number }) => void
  size?: IconButtonSize
  tone?: "ghost" | "accent" | "muted" | "active"
  /** Square corners, for chrome that is drawn without rounding (the player toolbar). */
  square?: boolean
  disabled?: boolean
}) {
  const box = boxes[size]
  const fill =
    tone === "accent" ? color.accent : tone === "muted" ? color.overlay : tone === "active" ? color.activeFill : "transparent"
  // On is a 3:1 fill plus a lighter glyph, not a hue swap: Shuffle and Repeat must read without color.
  const iconColor = tone === "accent" ? color.onAccent : tone === "active" ? color.text : color.secondary
  const chrome = useChromeFocus()
  const press = usePress(disabled)
  /** Tracked on the outer hit box: the painted layer opts out of hits, so it cannot hover itself. */
  const [hovered, setHovered] = useState(false)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const painted = innerSize(box.box, inset)
  return (
    <div
      testId={label}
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
        width: box.box,
        height: box.box,
        minWidth: box.box,
        minHeight: box.box,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        ...focusBorder(chrome.ring, "transparent", square ? 0 : radius.full),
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
          borderRadius: square ? 0 : radius.full,
          backgroundColor: hovered && !disabled && tone !== "accent" && tone !== "active" ? color.overlay : fill,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          // A painted child blocks hits to its clickable parent in gpuix. The outer div owns the click.
          pointerEvents: "none",
        }}
      >
        <Icon name={name} color={iconColor} size={box.icon} />
      </Motion.div>
    </div>
  )
}
