import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import { isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, measure, radius, stroke } from "../../theme.ts"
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
      testId="action-menu"
      role="menu"
      aria-label="Track actions"
      onMouseDownOutside={onClose}
      style={{
        ...stackStyle({ direction: "column", gap: "none" }),
        width: measure.menu,
        paddingTop: GAP.xs,
        paddingBottom: GAP.xs,
        borderRadius: radius.md,
        backgroundColor: color.raised,
        borderWidth: stroke.hairline,
        borderColor: color.borderStrong,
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
      testId={`menu-${item.id}`}
      role="menuitem"
      aria-label={item.label}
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
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        opacity: disabled ? 0.38 : 1,
        cursor: "default",
        ...focusBorder(focused),
        hover: disabled ? undefined : { backgroundColor: color.overlay },
      }}
    >
      <Txt tone="text" size="body" truncate>
        {item.label}
      </Txt>
    </div>
  )
}
