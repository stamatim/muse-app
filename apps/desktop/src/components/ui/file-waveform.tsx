import { barPlayed, downsampleFilePeaks, FILE_PEAK_BARS } from "../../file-peaks.ts"
import { color } from "../../theme.ts"

export function FileWaveform({
  peaks,
  progress,
  height,
  testId,
}: {
  peaks: number[]
  progress: number
  height: number
  testId?: string
}) {
  const bars = downsampleFilePeaks(peaks, FILE_PEAK_BARS)
  return (
    <div
      testId={testId}
      style={{
        width: "100%",
        height,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      {bars.map((magnitude, index) => (
        <div
          key={index}
          style={{
            flexGrow: 1,
            height: Math.max(2, Math.round(magnitude * height)),
            backgroundColor: barPlayed(index, bars.length, progress) ? color.primary : color.muted,
            // Each bar is a fill; without this they eat clicks meant for the seek bar.
            pointerEvents: "none",
          }}
        />
      ))}
    </div>
  )
}
