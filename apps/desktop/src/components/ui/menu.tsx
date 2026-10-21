import { motion as Motion } from "@gpuix/react"
import { useState } from "react"

import { useChromeFocus } from "../../chrome-focus.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { stepEnabled } from "../../menu-nav.ts"
import { overlayEnter, prefersReducedMotion } from "../../press-paint.ts"
import { color, measure, motion, radius, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export type MenuItem = {
  id: string
  label: string
  enabled?: boolean
}

/**
 * Row action menu. Takes keyboard focus when it opens so Up / Down / Home / End
 * walk the enabled items and Enter picks one. Chrome focus keeps those keys from
 * also moving the track list underneath.
 */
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
  const chrome = useChromeFocus()
  const enabled = items.map((item) => item.enabled !== false)
  const [active, setActive] = useState(() => stepEnabled(enabled, -1, 1))
  const pick = (index: number) => {
    const item = items[index]
    if (!item || item.enabled === false) return
    onPick(item.id)
    onClose()
  }
  return (
    <Motion.div initial={enter.initial} animate={enter.animate} transition={enter.transition} style={{ width: measure.menu }}>
    <div
      testId="action-menu"
      tabIndex={0}
      autoFocus
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onMouseDownOutside={onClose}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "down") setActive((current) => stepEnabled(enabled, current, 1))
        else if (key === "up") setActive((current) => stepEnabled(enabled, current, -1))
        else if (key === "home") setActive(stepEnabled(enabled, -1, 1))
        else if (key === "end") setActive(stepEnabled(enabled, enabled.length, -1))
        else if (key === "enter") pick(active)
        else if (key === "escape") onClose()
      }}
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
      {items.map((item, index) => (
        <div
          key={item.id}
          testId={`menu-${item.id}`}
          onClick={() => pick(index)}
          onMouseEnter={() => {
            if (item.enabled !== false) setActive(index)
          }}
          style={{
            ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
            height: measure.controlSm,
            minHeight: measure.controlSm,
            maxHeight: measure.controlSm,
            paddingLeft: GAP.md,
            paddingRight: GAP.md,
            opacity: item.enabled === false ? motion.disabledOpacity : 1,
            backgroundColor: index === active && item.enabled !== false ? color.overlay : "transparent",
            cursor: "default",
          }}
        >
          <Txt tone="text" size="body" truncate>
            {item.label}
          </Txt>
        </div>
      ))}
    </div>
    </Motion.div>
  )
}
