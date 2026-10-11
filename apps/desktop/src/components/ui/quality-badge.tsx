import { color, radius, space, stroke } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export function QualityBadge({ label }: { label: string }) {
  if (!label) return null
  return (
    <div
      style={{
        height: 18,
        paddingLeft: space[2],
        paddingRight: space[2],
        borderRadius: radius.sm,
        backgroundColor: color.overlay,
        borderWidth: stroke.hairline,
        borderColor: color.border,
        display: "flex",
        alignItems: "center",
        flexShrink: 0,
      }}
    >
      <Txt tone="secondary" size="micro" weight="medium">
        {label}
      </Txt>
    </div>
  )
}
