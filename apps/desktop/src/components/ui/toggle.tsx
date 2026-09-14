import { C, FONT } from "../../theme.ts"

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
        gap: 10,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <div
        style={{
          width: 36,
          height: 20,
          borderRadius: 10,
          paddingLeft: 2,
          paddingRight: 2,
          backgroundColor: on ? C.accent : C.overlayStrong,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: on ? "flex-end" : "flex-start",
        }}
      >
        <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: C.text }} />
      </div>
      <text style={{ color: C.text, fontSize: 13, fontFamily: FONT }}>{label}</text>
    </div>
  )
}
