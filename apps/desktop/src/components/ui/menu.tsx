import { motion as Motion } from "@gpuix/react"
import { useMemo, useState } from "react"

import { a11y } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { applyMenuKey, interpretMenuKey, stepEnabled } from "../../menu-nav.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, fill, measure, motion, radius, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export type MenuItem = {
  id: string
  label: string
  enabled?: boolean
  destructive?: boolean
}

type MenuKeyEvent = { key?: string; keyChar?: string; stopPropagation?: () => void }

export function ActionMenu({
  items,
  onPick,
  onClose,
}: {
  items: MenuItem[]
  onPick: (id: string) => void
  onClose: () => void
}) {
  const enabled = useMemo(() => items.map((item) => item.enabled !== false), [items])
  const [active, setActive] = useState(() => stepEnabled(enabled, -1, 1))
  const enter = overlayEnter(prefersReducedMotion())

  const onMenuKey = (event: MenuKeyEvent) => {
    const command = interpretMenuKey(event.key ?? event.keyChar ?? "")
    if (!command) return
    event.stopPropagation?.()
    if (command.type === "dismiss") {
      onClose()
      return
    }
    if (command.type === "activate") {
      const item = items[active]
      if (item && item.enabled !== false) {
        onPick(item.id)
        onClose()
      }
      return
    }
    setActive((current) => applyMenuKey(enabled, current, command))
  }

  return (
    <Motion.div initial={enter.initial} animate={enter.animate} transition={enter.transition} style={{ width: measure.menu }}>
      <div
        {...a11y({ role: "menu", "aria-label": "Track actions" })}
        testId="action-menu"
        tabIndex={0}
        autoFocus
        onKeyDown={onMenuKey}
        onMouseDownOutside={onClose}
        style={{
          ...capturePointer,
          ...stackStyle({ direction: "column", gap: "none" }),
          width: measure.menu,
          maxHeight: measure.menuMax,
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
        {items.map((item, index) => (
          <MenuRow
            key={item.id}
            item={item}
            active={index === active}
            onPick={onPick}
            onClose={onClose}
            onMenuKey={onMenuKey}
          />
        ))}
      </div>
    </Motion.div>
  )
}

function MenuRow({
  item,
  active,
  onPick,
  onClose,
  onMenuKey,
}: {
  item: MenuItem
  active: boolean
  onPick: (id: string) => void
  onClose: () => void
  onMenuKey: (event: MenuKeyEvent) => void
}) {
  const chrome = useChromeFocus()
  const disabled = item.enabled === false
  return (
    <div
      {...a11y({ role: "menuitem", "aria-label": item.label })}
      testId={`menu-${item.id}`}
      tabIndex={disabled ? undefined : active ? 0 : -1}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onClick={() => {
        if (disabled) return
        onPick(item.id)
        onClose()
      }}
      onKeyDown={onMenuKey}
      style={{
        ...hitBox,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        height: measure.control,
        minHeight: measure.control,
        maxHeight: measure.control,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
        backgroundColor: active ? fill.raisedHover : fill.raised,
        opacity: disabled ? motion.disabledOpacity : 1,
        cursor: "default",
        ...focusBorder(chrome.ring || active),
        hover: disabled ? undefined : { backgroundColor: fill.raisedHover },
      }}
    >
      <Txt tone={item.destructive ? "destructive" : "foreground"} size="body" truncate>
        {item.label}
      </Txt>
    </div>
  )
}
