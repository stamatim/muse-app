import { color, measure, radius, space, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export function QualityBadge({ label }: { label: string }) {
  return (
    <div
      style={{
        width: measure.badgeCol,
        height: 20,
        paddingLeft: space[2],
        paddingRight: space[2],
        borderRadius: radius.sm,
        backgroundColor: label ? color.overlay : "transparent",
        borderWidth: label ? stroke.hairline : 0,
        borderColor: color.border,
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        flexShrink: 0,
      }}
    >
      {label ? (
        <Txt tone="secondary" size="micro" weight="medium" truncate>
          {label}
        </Txt>
      ) : null}
    </div>
  )
}
