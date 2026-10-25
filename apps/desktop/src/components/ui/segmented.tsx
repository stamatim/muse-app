import { useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused, useKeyboardModality } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox, passthrough } from "../../hit.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { color, fill, measure, radius, type } from "../../theme.ts"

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
  const keyboardNav = useKeyboardModality()
  const move = (from: T, delta: number) => {
    const index = options.findIndex((option) => option.id === from)
    if (index < 0) return
    const next = options[(index + delta + options.length) % options.length]
    if (next) onChange(next.id)
  }
  return (
    <div
      {...a11y({ role: "tablist", "aria-label": "Settings" })}
      testId="settings-tabs"
      style={{
        height: measure.button,
        minHeight: measure.button,
        maxHeight: measure.button,
        paddingLeft: measure.segmentPad,
        paddingRight: measure.segmentPad,
        paddingTop: measure.segmentPad,
        paddingBottom: measure.segmentPad,
        borderRadius: radius.lg,
        backgroundColor: color.muted,
        ...stackStyle({ direction: "row", gap: "xs", align: "center" }),
        flexShrink: 0,
        alignSelf: "flex-start",
      }}
    >
      {options.map((option) => {
        const active = option.id === value
        const focused = keyboardNav && focusId === option.id
        return (
          <div
            key={option.id}
            {...a11y({ role: "tab", "aria-selected": active, "aria-label": option.label })}
            testId={`tab-${option.id}`}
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
              if (key === "home" && options[0]) onChange(options[0].id)
              if (key === "end") {
                const last = options.at(-1)
                if (last) onChange(last.id)
              }
            }}
            onClick={() => onChange(option.id)}
            style={{
              ...hitBox,
              height: measure.button - measure.segmentPad * 2,
              paddingLeft: GAP.md,
              paddingRight: GAP.md,
              borderRadius: radius.md,
              backgroundColor: active ? fill.input : color.muted,
              display: "flex",
              alignItems: "center",
              cursor: "default",
              ...focusBorder(focused, active ? color.border : "transparent"),
            }}
          >
            <text
              style={{
                ...passthrough,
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
