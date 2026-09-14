import { C, FONT } from "../../theme.ts"

export function TextField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT, fontWeight: 600 }}>{label}</text>
      <div
        style={{
          height: 32,
          paddingLeft: 10,
          paddingRight: 10,
          borderRadius: 8,
          backgroundColor: C.raised,
          borderWidth: 1,
          borderColor: C.border,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <input
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.value ?? "")}
          theme={{ caret: C.accent }}
          style={{ flexGrow: 1, minWidth: 0, fontSize: 13, fontFamily: FONT, color: C.text }}
        />
      </div>
    </div>
  )
}
