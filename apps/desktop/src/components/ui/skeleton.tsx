import { passthrough } from "../../hit.ts"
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
        ...passthrough,
        width,
        height,
        borderRadius: corner,
        backgroundColor: color.muted,
        flexShrink: 0,
        pointerEvents: "none",
      }}
    />
  )
}
