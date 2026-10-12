import { color, measure, radius, space } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export const SORT_CHIP_ARROW_SLOT = 10

/** Compact toolbar chip. Height is identical selected or not; the arrow has a fixed slot. */
export function SortChip({
  label,
  active,
  dir,
  onClick,
}: {
  label: string
  active: boolean
  dir: "asc" | "desc"
  onClick: () => void
}) {
  return (
    <div
      testId={`sort-${label}`}
      onClick={onClick}
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        flexShrink: 0,
        paddingLeft: space[3],
        paddingRight: space[2],
        borderRadius: radius.md,
        backgroundColor: active ? color.accentSubtle : "transparent",
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[1],
        overflow: "hidden",
        cursor: "default",
      }}
    >
      <Txt
        tone={active ? "accent" : "tertiary"}
        size="caption"
        weight={active ? "semibold" : "regular"}
        truncate
        style={{ whiteSpace: "nowrap", lineHeight: measure.controlSm }}
      >
        {label}
      </Txt>
      <Txt
        tone={active ? "accent" : "tertiary"}
        size="caption"
        weight={active ? "semibold" : "regular"}
        style={{
          width: SORT_CHIP_ARROW_SLOT,
          flexShrink: 0,
          whiteSpace: "nowrap",
          lineHeight: measure.controlSm,
        }}
      >
        {active ? (dir === "asc" ? "↑" : "↓") : " "}
      </Txt>
    </div>
  )
}
