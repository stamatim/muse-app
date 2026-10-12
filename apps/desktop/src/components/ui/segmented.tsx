import { useState } from "react"

import { isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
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
  const [focusId, setFocusId] = useState<T | null>(null)
  const move = (from: T, delta: number) => {
    const index = options.findIndex((option) => option.id === from)
    if (index < 0) return
    const next = options[(index + delta + options.length) % options.length]
    if (next) onChange(next.id)
  }
  return (
    <div
      testId="settings-tabs"
      role="tablist"
      aria-label="Settings"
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
        const focused = focusId === option.id
        return (
          <div
            key={option.id}
            testId={`tab-${option.id}`}
            role="tab"
            aria-label={option.label}
            aria-selected={active}
            tabIndex={0}
            onFocus={() => {
              setFocusId(option.id)
              setChromeFocused(true)
            }}
            onBlur={() => {
              setFocusId((current) => (current === option.id ? null : current))
              setChromeFocused(false)
            }}
            onKeyDown={(event) => {
              const key = (event.key ?? event.keyChar ?? "").toLowerCase()
              if (isActivateKey(key)) onChange(option.id)
              if (key === "left") move(option.id, -1)
              if (key === "right") move(option.id, 1)
              if (key === "home") options[0] && onChange(options[0].id)
              if (key === "end") options.at(-1) && onChange(options.at(-1)!.id)
            }}
            onClick={() => onChange(option.id)}
            style={{
              height: measure.controlSm - 6,
              paddingLeft: GAP.md,
              paddingRight: GAP.md,
              borderRadius: radius.sm,
              backgroundColor: active ? color.raised : "transparent",
              display: "flex",
              alignItems: "center",
              cursor: "default",
              ...focusBorder(focused, active ? color.border : "transparent"),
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
