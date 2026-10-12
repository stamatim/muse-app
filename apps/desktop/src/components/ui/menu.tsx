import { color, measure, radius, space, stroke } from "../../theme.ts"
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
  return (
    <div
      testId="action-menu"
      onMouseDownOutside={onClose}
      style={{
        width: measure.menu,
        paddingTop: space[1],
        paddingBottom: space[1],
        borderRadius: radius.md,
        backgroundColor: color.raised,
        borderWidth: stroke.hairline,
        borderColor: color.borderStrong,
        display: "flex",
        flexDirection: "column",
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
            height: measure.controlSm,
            minHeight: measure.controlSm,
            maxHeight: measure.controlSm,
            paddingLeft: space[3],
            paddingRight: space[3],
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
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
  )
}
