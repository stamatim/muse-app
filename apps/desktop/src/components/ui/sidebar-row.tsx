import { useState } from "react"

import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import type { IconName } from "../../icons.ts"
import { color, measure, radius, space } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { Txt } from "./txt.tsx"

export function SidebarRow({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: IconName
  label: string
  count?: number
  active?: boolean
  onClick?: () => void
}) {
  const [focused, setFocused] = useState(false)
  return (
    <div
      tabIndex={0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter") onClick?.()
      }}
      onClick={onClick}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        height: measure.icon,
        minHeight: measure.icon,
        maxHeight: measure.icon,
        flexShrink: 0,
        paddingLeft: space[3],
        paddingRight: space[3],
        borderRadius: radius.md,
        overflow: "hidden",
        backgroundColor: active ? color.overlayStrong : "transparent",
        cursor: "default",
        ...focusBorder(focused, "transparent"),
        hover: { backgroundColor: active ? color.overlayStrong : color.overlay },
        active: { backgroundColor: color.overlayStrong },
      }}
    >
      <Icon name={icon} color={active ? color.text : color.tertiary} />
      <Txt tone={active ? "text" : "secondary"} size="body" truncate style={{ flexGrow: 1, whiteSpace: "nowrap" }}>
        {label}
      </Txt>
      {typeof count === "number" ? (
        <Txt tone="tertiary" size="micro" mono>
          {String(count)}
        </Txt>
      ) : null}
    </div>
  )
}
