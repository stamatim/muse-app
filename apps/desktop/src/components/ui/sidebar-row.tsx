import { useState } from "react"

import { isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import type { IconName } from "../../icons.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { color, measure, radius } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { Spacer } from "./stack.tsx"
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
      role="button"
      aria-label={typeof count === "number" ? `${label}, ${count}` : label}
      aria-selected={Boolean(active)}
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
        if (isActivateKey(key)) onClick?.()
      }}
      onClick={onClick}
      style={{
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        height: measure.icon,
        minHeight: measure.icon,
        maxHeight: measure.icon,
        flexShrink: 0,
        paddingLeft: GAP.md,
        paddingRight: GAP.md,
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
      <Spacer />
      {typeof count === "number" ? (
        <Txt tone="tertiary" size="micro" mono>
          {String(count)}
        </Txt>
      ) : null}
    </div>
  )
}
