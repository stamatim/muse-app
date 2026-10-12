import { progressRatio } from "../../job-status.ts"
import { color, radius } from "../../theme.ts"

export function ProgressBar({
  done,
  total,
  width = 96,
}: {
  done: number
  total: number
  width?: number
}) {
  const ratio = progressRatio(done, total)
  if (total <= 0) return null
  return (
    <div
      testId="job-progress"
      role="progressbar"
      aria-label="Job progress"
      aria-valuetext={`${done} of ${total}`}
      style={{
        width,
        height: 3,
        borderRadius: radius.full,
        backgroundColor: color.overlayStrong,
        overflow: "hidden",
        flexShrink: 0,
        display: "flex",
        flexDirection: "row",
      }}
    >
      <div
        style={{
          flexGrow: ratio,
          flexShrink: 0,
          flexBasis: 0,
          height: 3,
          backgroundColor: color.accent,
        }}
      />
      <div style={{ flexGrow: 1 - ratio, flexShrink: 0, flexBasis: 0, height: 3 }} />
    </div>
  )
}
