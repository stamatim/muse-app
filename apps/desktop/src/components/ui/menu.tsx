import { motion as Motion } from "@gpuix/react"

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
        <div
          key={item.id}
          testId={`menu-${item.id}`}
          tabIndex={item.enabled === false ? undefined : 0}
          onClick={() => {
            if (item.enabled === false) return
            onPick(item.id)
            onClose()
          }}
          onKeyDown={(event) => {
            const key = (event.key ?? event.keyChar ?? "").toLowerCase()
            if (key === "enter" && item.enabled !== false) {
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
            opacity: item.enabled === false ? 0.38 : 1,
            cursor: "default",
            hover: item.enabled === false ? undefined : { backgroundColor: color.overlay },
          }}
        >
          <Txt tone={item.destructive ? "text" : "text"} size="body" truncate>
            {item.label}
          </Txt>
        </div>
      ))}
    </div>
    </Motion.div>
  )
}
