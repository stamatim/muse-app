import type { IconName } from "../../icons.ts"
import { C, FONT } from "../../theme.ts"
import { Icon } from "./icon.tsx"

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
        gap: 10,
        height: 34,
        paddingLeft: 10,
        paddingRight: 10,
        borderRadius: 8,
        backgroundColor: active ? C.overlayStrong : "transparent",
        cursor: "pointer",
        hover: { backgroundColor: active ? C.overlayStrong : C.overlay },
      }}
    >
      <Icon name={icon} color={active ? C.accent : C.tertiary} />
      <text
        style={{
          color: active ? C.text : C.secondary,
          fontSize: 13,
          fontFamily: FONT,
          flexGrow: 1,
        }}
      >
        {label}
      </text>
      {typeof count === "number" ? (
        <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT }}>{String(count)}</text>
      ) : null}
    </div>
  )
}
