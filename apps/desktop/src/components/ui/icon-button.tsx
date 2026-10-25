import { motion as Motion } from "@gpuix/react"
import { a11y, isActivateKey } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, expandHit, passthrough } from "../../hit.ts"
import type { IconName } from "../../icons.ts"
import { innerSize, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "../../press-paint.ts"
import { color, fill, measure, radius, space, type } from "../../theme.ts"
import { usePress } from "../../use-press.ts"
import { Icon } from "./icon.tsx"

export type IconButtonSize = "xs" | "sm" | "md" | "lg"
export type IconButtonTone = "ghost" | "primary" | "accent" | "muted" | "active"

const boxes: Record<IconButtonSize, { box: number; icon: number; radius: number }> = {
  xs: { box: measure.iconXs, icon: type.size.caption, radius: radius.md },
  sm: { box: measure.iconSm, icon: type.size.bodyLg, radius: radius.md },
  md: { box: measure.icon, icon: space[4], radius: radius.md },
  lg: { box: measure.play, icon: space[4], radius: radius.md },
}

/** On-state uses the chromatic selection wash + primary icon, not secondary (same hex as hover). */
export const iconButtonPaint = (tone: IconButtonTone) => {
  const filled = tone === "primary" || tone === "accent"
  return {
    fill: filled
      ? color.primary
      : tone === "muted"
        ? color.muted
        : tone === "active"
          ? fill.selection
          : "transparent",
    icon: filled ? color.primaryForeground : tone === "active" ? color.primary : color.mutedForeground,
    hover: filled ? color.primary : color.accent,
  }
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
  /** Pointer clicks pass the event (for anchoring a menu); Enter passes nothing. */
  onClick?: (event?: { x?: number; y?: number }) => void
  size?: IconButtonSize
  tone?: IconButtonTone
  disabled?: boolean
  expanded?: boolean
  selected?: boolean
}) {
  const box = boxes[size]
  const look = iconButtonPaint(tone)
  const hit = expandHit(box.box)
  const chrome = useChromeFocus()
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
        position: "relative",
        pointerEvents: "none",
      }}
    >
      <div
        {...a11y({
          role: "button",
          "aria-label": label,
          "aria-expanded": expanded,
          "aria-pressed": selected,
        })}
        testId={label}
        tabIndex={disabled ? undefined : 0}
        onFocus={chrome.onFocus}
        onBlur={chrome.onBlur}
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
          ...capturePointer,
          position: "absolute",
          left: hit.inset,
          top: hit.inset,
          width: hit.hit,
          height: hit.hit,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "default",
          hover: disabled ? undefined : { backgroundColor: look.hover },
        }}
      >
        <div
          style={{
            ...passthrough,
            width: box.box,
            height: box.box,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            ...focusBorder(chrome.ring, "transparent", box.radius),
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
              ...passthrough,
              borderRadius: box.radius,
              backgroundColor: look.fill,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={name} color={look.icon} size={box.icon} />
          </Motion.div>
        </div>
      </div>
    </div>
  )
}
