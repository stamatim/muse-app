import { useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import type { IconName } from "../../icons.ts"
import { hitBox } from "../../hit.ts"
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
      {...a11y({
        role: "button",
        "aria-label": typeof count === "number" ? `${label}, ${count}` : label,
        "aria-selected": Boolean(active),
      })}
      testId={label}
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
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onClick?.()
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
        ...hitBox,
        backgroundColor: active ? color.sidebarAccent : color.sidebar,
        cursor: "default",
        ...focusBorder(focused, "transparent"),
        hover: { backgroundColor: active ? color.sidebarAccent : color.accent },
        active: { backgroundColor: color.sidebarAccent },
      }}
    >
      <Icon name={icon} color={active ? color.sidebarPrimary : color.mutedForeground} />
      <Txt tone={active ? "foreground" : "muted"} size="body" truncate style={{ flexGrow: 1, whiteSpace: "nowrap" }}>
        {label}
      </Txt>
      <Spacer />
      {typeof count === "number" ? (
        <Txt tone="muted" size="micro" mono>
          {String(count)}
        </Txt>
      ) : null}
    </div>
  )
}
