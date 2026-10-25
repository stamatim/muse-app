import { a11y, isActivateKey } from "../../a11y.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { focusBorder } from "../../focus-style.ts"
import { hitBox, passthrough } from "../../hit.ts"
import { stackStyle } from "../../layout.ts"
import { color, measure, motion, radius } from "../../theme.ts"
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
  const chrome = useChromeFocus()
  return (
    <div
      {...a11y({ role: "switch", "aria-label": label, "aria-checked": on })}
      tabIndex={disabled ? undefined : 0}
      testId={label}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        if (disabled) return
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onChange(!on)
      }}
      onClick={disabled ? undefined : () => onChange(!on)}
      style={{
        ...hitBox,
        ...stackStyle({ direction: "row", gap: "md", align: "center" }),
        minHeight: measure.control,
        cursor: "default",
        opacity: disabled ? motion.disabledOpacity : 1,
        borderRadius: radius.md,
        ...focusBorder(chrome.ring),
      }}
    >
      <div
        style={{
          ...passthrough,
          width: measure.controlSm,
          height: measure.slim,
          borderRadius: radius.full,
          paddingLeft: measure.playhead,
          paddingRight: measure.playhead,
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
            width: measure.switchThumb,
            height: measure.switchThumb,
            borderRadius: radius.full,
            backgroundColor: on ? color.primaryForeground : color.foreground,
          }}
        />
      </div>
      <Txt size="body">{label}</Txt>
    </div>
  )
}
