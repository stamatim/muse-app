import { color, measure } from "../../theme.ts"

export function ResizeHandle({
  label,
  onDragStart,
}: {
  label: string
  onDragStart: (x: number) => void
}) {
  return (
    <div
      testId={label}
      role="separator"
      aria-label={label}
      onMouseDown={(event) => {
        if (event.x == null) return
        onDragStart(event.x)
      }}
      style={{
        width: measure.resize,
        height: "100%",
        flexShrink: 0,
        cursor: "default",
        backgroundColor: "transparent",
        hover: { backgroundColor: color.accentMuted },
      }}
    />
  )
}
