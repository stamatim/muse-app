import { visHeights, visMode, VIS_BARS, type VisMode } from "../../bar-visualizer.ts"
import { prefersReducedMotion } from "../../press-paint.ts"
import { color, radius, visColor } from "../../theme.ts"

export function BarVisualizer({
  spectrum,
  playing,
  loaded,
  buffering,
  nowMs,
  width,
  height,
  bars = VIS_BARS,
  testId,
}: {
  spectrum: readonly number[]
  playing: boolean
  loaded: boolean
  buffering?: boolean
  nowMs: number
  width: number
  height: number
  bars?: number
  testId?: string
}) {
  const mode: VisMode = visMode({ loaded, playing, buffering, reduced: prefersReducedMotion() })
  const heights = visHeights(spectrum, mode, nowMs, bars)
  const gap = 2
  const barW = Math.max(2, Math.floor((width - gap * (bars - 1)) / bars))
  return (
    <div
      testId={testId ?? "bar-visualizer"}
      style={{
        width,
        height,
        flexShrink: 0,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap,
      }}
    >
      {heights.map((value, index) => {
        const px = Math.max(3, Math.round(value * height))
        return (
          <div
            key={index}
            style={{
              width: barW,
              height: px,
              borderRadius: radius.full,
              backgroundColor: mode === "wave" ? visColor(value) : color.overlayStrong,
              flexShrink: 0,
            }}
          />
        )
      })}
    </div>
  )
}
