import { a11y } from "../../a11y.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { color, fill, measure, radius, stroke, type } from "../../theme.ts"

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
      {...a11y({ role: "tablist", "aria-label": "Settings" })}
      testId="settings-tabs"
      style={{
        height: measure.button,
        minHeight: measure.button,
        maxHeight: measure.button,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 3,
        paddingBottom: 3,
        borderRadius: radius.lg,
        backgroundColor: color.muted,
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
            {...a11y({ role: "tab", "aria-selected": active, "aria-label": option.label })}
            testId={`tab-${option.id}`}
            onClick={() => onChange(option.id)}
            style={{
              height: measure.button - 6,
              paddingLeft: GAP.md,
              paddingRight: GAP.md,
              borderRadius: radius.md,
              backgroundColor: active ? fill.input : "transparent",
              borderWidth: active ? stroke.hairline : 0,
              borderColor: color.border,
              display: "flex",
              alignItems: "center",
              cursor: "default",
            }}
          >
            <text
              style={{
                color: active ? color.foreground : color.mutedForeground,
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
