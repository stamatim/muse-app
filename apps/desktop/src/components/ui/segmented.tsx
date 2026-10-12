import { GAP, stackStyle } from "../../layout.ts"
import { color, measure, radius, stroke, type } from "../../theme.ts"

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { id: T; label: string }[]
  onChange: (id: T) => void
}) {
  return (
    <div
      testId="settings-tabs"
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 3,
        paddingBottom: 3,
        borderRadius: radius.md,
        backgroundColor: color.overlay,
        ...stackStyle({ direction: "row", gap: "xs", align: "center" }),
        flexShrink: 0,
        alignSelf: "flex-start",
      }}
    >
      {options.map((option) => {
        const active = option.id === value
        return (
          <div
            key={option.id}
            testId={`tab-${option.id}`}
            onClick={() => onChange(option.id)}
            style={{
              height: measure.controlSm - 6,
              paddingLeft: GAP.md,
              paddingRight: GAP.md,
              borderRadius: radius.sm,
              backgroundColor: active ? color.raised : "transparent",
              borderWidth: active ? stroke.hairline : 0,
              borderColor: color.border,
              display: "flex",
              alignItems: "center",
              cursor: "default",
            }}
          >
            <text
              style={{
                color: active ? color.text : color.tertiary,
                fontSize: type.size.caption,
                fontFamily: type.family,
                fontWeight: type.weight.medium,
              }}
            >
              {option.label}
            </text>
          </div>
        )
      })}
    </div>
  )
}
