import { useState } from "react"

import { a11y, isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox, passthrough } from "../../hit.ts"
import { stackStyle } from "../../layout.ts"
import { color, motion, radius } from "../../theme.ts"
import { Txt } from "./txt.tsx"

export function Toggle({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean
  label: string
  disabled?: boolean
  onChange: (value: boolean) => void
}) {
  const [focused, setFocused] = useState(false)
  return (
    <div
      {...a11y({ role: "switch", "aria-label": label, "aria-selected": on })}
      tabIndex={disabled ? undefined : 0}
      testId={label}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        if (disabled) return
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onChange(!on)
      }}
      onClick={disabled ? undefined : () => onChange(!on)}
      style={{
        ...hitBox,
        ...stackStyle({ direction: "row", gap: "md", align: "center" }),
        cursor: "default",
        opacity: disabled ? motion.disabledOpacity : 1,
        borderRadius: radius.md,
        ...focusBorder(focused),
      }}
    >
      <div
        style={{
          ...passthrough,
          width: 32,
          height: 18,
          borderRadius: radius.full,
          paddingLeft: 2,
          paddingRight: 2,
          backgroundColor: on ? color.primary : color.input,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: on ? "flex-end" : "flex-start",
        }}
      >
        <div
          style={{
            ...passthrough,
            width: 14,
            height: 14,
            borderRadius: radius.full,
            backgroundColor: on ? color.primaryForeground : color.foreground,
          }}
        />
      </div>
      <Txt size="body">{label}</Txt>
    </div>
  )
}
