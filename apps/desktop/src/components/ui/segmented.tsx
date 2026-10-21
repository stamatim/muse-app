import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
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
  const chrome = useChromeFocus()
  const at = Math.max(0, options.findIndex((option) => option.id === value))
  const step = (delta: number) => {
    const next = options[Math.min(options.length - 1, Math.max(0, at + delta))]
    if (next && next.id !== value) onChange(next.id)
  }
  return (
    <div
      testId="settings-tabs"
      tabIndex={0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") step(-1)
        else if (key === "right") step(1)
        else if (key === "home") step(-options.length)
        else if (key === "end") step(options.length)
      }}
      style={{
        height: measure.controlSm,
        minHeight: measure.controlSm,
        maxHeight: measure.controlSm,
        // 2px + the 1px focus hairline keeps the 3px inset the chips were drawn for.
        paddingLeft: 2,
        paddingRight: 2,
        paddingTop: 2,
        paddingBottom: 2,
        borderRadius: radius.md,
        backgroundColor: color.overlay,
        ...stackStyle({ direction: "row", gap: "xs", align: "center" }),
        flexShrink: 0,
        alignSelf: "flex-start",
        ...focusBorder(chrome.ring),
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
