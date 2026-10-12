import type { IconName } from "../../icons.ts"
import { color, measure, radius, space, type } from "../../theme.ts"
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
  return (
    <div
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
        paddingLeft: space[2],
        paddingRight: space[2],
        borderRadius: radius.md,
        overflow: "hidden",
        backgroundColor: active ? color.overlayStrong : "transparent",
        cursor: "default",
        hover: { backgroundColor: active ? color.overlayStrong : color.overlay },
        active: { backgroundColor: color.overlayStrong },
      }}
    >
      <div
        style={{
          width: 2,
          height: 14,
          borderRadius: radius.full,
          backgroundColor: active ? color.accent : "transparent",
          flexShrink: 0,
        }}
      />
      <Icon name={icon} color={active ? color.accent : color.tertiary} />
      <Txt tone={active ? "text" : "secondary"} size="body" truncate style={{ flexGrow: 1, whiteSpace: "nowrap" }}>
        {label}
      </Txt>
      {typeof count === "number" ? (
        <text
          style={{
            color: color.tertiary,
            fontSize: type.size.micro,
            fontFamily: type.family,
          }}
        >
          {String(count)}
        </text>
      ) : null}
    </div>
  )
}
