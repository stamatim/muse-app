import { color, motion, radius, space } from "../../theme.ts"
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
  return (
    <div
      onClick={disabled ? undefined : () => onChange(!on)}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[3],
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? motion.disabledOpacity : 1,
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
