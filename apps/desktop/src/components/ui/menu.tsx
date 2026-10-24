import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, fill, measure, motion, radius, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export type MenuItem = {
  id: string
  label: string
  enabled?: boolean
  destructive?: boolean
}

export function ActionMenu({
  items,
  onPick,
  onClose,
}: {
  items: MenuItem[]
  onPick: (id: string) => void
  onClose: () => void
}) {
  const enter = overlayEnter(prefersReducedMotion())
  return (
    <Motion.div initial={enter.initial} animate={enter.animate} transition={enter.transition} style={{ width: measure.menu }}>
      <div
        {...a11y({ role: "menu", "aria-label": "Track actions" })}
        testId="action-menu"
        onMouseDownOutside={onClose}
        style={{
          ...capturePointer,
          ...stackStyle({ direction: "column", gap: "none" }),
          width: measure.menu,
          maxHeight: 320,
          overflowY: "scroll",
          minHeight: 0,
          paddingTop: GAP.xs,
          paddingBottom: GAP.xs,
          borderRadius: radius.lg,
          backgroundColor: fill.raised,
          borderWidth: stroke.hairline,
          borderColor: color.border,
        }}
      >
        {items.map((item) => (
          <MenuRow key={item.id} item={item} onPick={onPick} onClose={onClose} />
        ))}
      </div>
    </Motion.div>
  )
}

function MenuRow({
  item,
  onPick,
  onClose,
}: {
  item: MenuItem
  onPick: (id: string) => void
  onClose: () => void
}) {
  const [focused, setFocused] = useState(false)
  const disabled = item.enabled === false
  return (
    <div
      {...a11y({ role: "menuitem", "aria-label": item.label })}
      testId={`menu-${item.id}`}
      tabIndex={disabled ? undefined : 0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onClick={() => {
        if (disabled) return
        onPick(item.id)
        onClose()
      }}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (isActivateKey(key) && !disabled) {
          onPick(item.id)
          onClose()
        }
        if (key === "escape") onClose()
      }}
      style={{
        ...hitBox,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        backgroundColor: fill.raised,
        opacity: disabled ? motion.disabledOpacity : 1,
        cursor: "default",
        ...focusBorder(focused),
        hover: disabled ? undefined : { backgroundColor: color.accent },
      }}
    >
      <Txt tone={item.destructive ? "destructive" : "foreground"} size="body" truncate>
        {item.label}
      </Txt>
    </div>
  )
}
