import { color, radius } from "../../theme.ts"

export function Skeleton({
  width,
  height,
  corner = radius.sm,
  testId,
}: {
  width: number
  height: number
  corner?: number
  testId?: string
}) {
  return (
    <div
      testId={testId ?? "skeleton"}
      style={{
        width,
        height,
        borderRadius: corner,
        backgroundColor: color.overlay,
        flexShrink: 0,
        pointerEvents: "none",
      }}
    />
  )
}
