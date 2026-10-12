import { useState } from "react"

import { isActivateKey } from "../../a11y.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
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
      role="switch"
      aria-label={label}
      aria-selected={on}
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
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (isActivateKey(key)) onChange(!on)
      }}
      onClick={disabled ? undefined : () => onChange(!on)}
      style={{
        ...stackStyle({ direction: "row", gap: "md", align: "center" }),
        cursor: "default",
        opacity: disabled ? motion.disabledOpacity : 1,
        borderRadius: radius.md,
        ...focusBorder(focused),
      }}
    >
      <div
        style={{
          width: 36,
          height: 20,
          borderRadius: radius.full,
          paddingLeft: 2,
          paddingRight: 2,
          backgroundColor: on ? color.accent : color.overlayStrong,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: on ? "flex-end" : "flex-start",
        }}
      >
        <div
          style={{
            width: 16,
            height: 16,
            borderRadius: radius.full,
            backgroundColor: on ? color.onAccent : color.text,
          }}
        />
      </div>
      <Txt size="body">{label}</Txt>
    </div>
  )
}
