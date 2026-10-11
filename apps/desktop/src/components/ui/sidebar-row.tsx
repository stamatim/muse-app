import type { IconName } from "../../icons.ts"
import { color, radius, space, type } from "../../theme.ts"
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
        height: 36,
        paddingLeft: space[2],
        paddingRight: space[2],
        borderRadius: radius.md,
        backgroundColor: active ? color.overlayStrong : "transparent",
        cursor: "pointer",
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
      <Txt tone={active ? "text" : "secondary"} size="body" style={{ flexGrow: 1 }}>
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
