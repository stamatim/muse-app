import { useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"

import { seekValueText } from "../../a11y.ts"
import { SEEK_STEP_SECS } from "../../app-keys.ts"
import { setChromeFocused } from "../../chrome-focus.ts"
import { hasUsablePeaks } from "../../file-peaks.ts"
import { focusBorder } from "../../focus-style.ts"
import { formatTime } from "../../player-runtime.ts"
import { FileWaveform } from "./file-waveform.tsx"
import {
  beginDrag,
  endDrag,
  moveDrag,
  paintedTrackBounds,
  ratioFromPointer,
  tooltipLeft,
  type DragState,
} from "../../scrubber.ts"
import { GAP, stackStyle } from "../../layout.ts"
import { color, measure, radius, stroke, type } from "../../theme.ts"

const TOOLTIP_WIDTH = 52

export function SeekBar({
  progress,
  duration,
  positionSecs,
  disabled,
  peaks,
  onSeek,
  onScrubDrag,
}: {
  progress: number
  duration: number
  positionSecs: number
  disabled: boolean
  peaks?: number[] | null
  onSeek: (ratio: number) => void
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
}) {
  const { renderer } = useGpuix()
  const trackRef = useRef<PublicInstance>(null)
  const dragRef = useRef<DragState>({ phase: "idle", ratio: null, lastSeekAt: 0 })
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)

  const readBounds = () =>
    paintedTrackBounds(renderer, trackRef.current?.id)

  const ratioAt = (x: number | undefined): number | null => {
    if (x == null || !Number.isFinite(x)) return null
    const bounds = readBounds()
    if (!bounds) return null
    return ratioFromPointer(x, bounds)
  }

  const shown = drag ?? progress
  const tip = drag ?? hover
  const bounds = readBounds()

  const finish = () => {
    const ended = endDrag(dragRef.current)
    dragRef.current = { phase: "idle", ratio: null, lastSeekAt: 0 }
    if (ended.seek && ended.ratio != null) onSeek(ended.ratio)
    setDrag(null)
    setHover(null)
    onScrubDrag?.(null, null)
  }

  const applyPointer = (x: number, live: boolean) => {
    const next = ratioAt(x)
    if (next == null) return
    setHover(next)
    if (!live) return
    const moved = moveDrag(dragRef.current, next, Date.now())
    dragRef.current = moved.state
    setDrag(next)
    if (moved.seek) onSeek(next)
  }

  useEffect(() => () => onScrubDrag?.(null, null), [onScrubDrag])

  return (
    <div
      tabIndex={disabled ? undefined : 0}
      testId="seek-scrubber"
      role="slider"
      aria-label="Seek"
      aria-valuetext={seekValueText(formatTime(drag != null ? shown * duration : positionSecs), formatTime(duration))}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        if (disabled || duration <= 0) return
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") onSeek(Math.max(0, (positionSecs - SEEK_STEP_SECS) / duration))
        else if (key === "right") onSeek(Math.min(1, (positionSecs + SEEK_STEP_SECS) / duration))
        else if (key === "home") onSeek(0)
        else if (key === "end") onSeek(1)
      }}
      style={{
        flexGrow: 1,
        minWidth: 0,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        borderRadius: radius.md,
        ...focusBorder(focused),
      }}
    >
      <text
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.tertiary,
          fontSize: type.size.micro,
          fontFamily: type.mono,
        }}
      >
        {formatTime(drag != null ? shown * duration : positionSecs)}
      </text>
      <div
        ref={trackRef}
        testId="seek-track"
        onMouseDown={(event) => {
          if (disabled) return
          const next = ratioAt(event.x)
          if (next == null) return
          dragRef.current = beginDrag(next, Date.now())
          setDrag(next)
          setHover(next)
          onSeek(next)
          onScrubDrag?.((x) => applyPointer(x, true), finish)
        }}
        onMouseMove={(event) => {
          if (disabled || event.x == null) return
          if (dragRef.current.phase === "idle") setHover(ratioAt(event.x))
        }}
        onMouseLeave={() => {
          if (dragRef.current.phase === "idle") setHover(null)
        }}
        onMouseUp={finish}
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.waveformHit,
          position: "relative",
          display: "flex",
          alignItems: "center",
          cursor: "default",
        }}
      >
        {tip != null && !disabled ? (
          <div
            testId="seek-tooltip"
            style={{
              position: "absolute",
              top: 0,
              left: tooltipLeft(tip, bounds?.width ?? 0, TOOLTIP_WIDTH),
              width: TOOLTIP_WIDTH,
              height: 18,
              borderRadius: radius.md,
              backgroundColor: color.raised,
              borderWidth: stroke.hairline,
              borderColor: color.borderStrong,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <text
              style={{
                color: color.text,
                fontSize: type.size.micro,
                fontFamily: type.mono,
                fontWeight: type.weight.medium,
              }}
            >
              {formatTime(tip * duration)}
            </text>
          </div>
        ) : null}
        <div
          style={{
            width: "100%",
            height: measure.seek,
            borderRadius: radius.full,
            backgroundColor: color.overlayStrong,
            display: "flex",
            flexDirection: "row",
            alignItems: "stretch",
            overflow: "hidden",
            pointerEvents: "none",
            position: "relative",
          }}
        >
          {hasUsablePeaks(peaks) ? (
            <div
              testId="seek-waveform"
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: "100%",
                height: "100%",
              }}
            >
              <FileWaveform peaks={peaks} progress={shown} height={measure.seek} />
            </div>
          ) : (
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "row",
              }}
            >
              <div
                style={{
                  flexGrow: shown,
                  flexShrink: 0,
                  flexBasis: 0,
                  height: measure.seek,
                  backgroundColor: color.accent,
                }}
              />
              <div
                style={{
                  flexGrow: 1 - shown,
                  flexShrink: 0,
                  flexBasis: 0,
                  height: measure.seek,
                }}
              />
            </div>
          )}
          <div
            style={{
              width: "100%",
              height: measure.seek,
              display: "flex",
              flexDirection: "row",
              alignItems: "stretch",
            }}
          >
            <div
              style={{
                flexGrow: shown,
                flexShrink: 0,
                flexBasis: 0,
                height: measure.seek,
              }}
            />
            <div
              testId="seek-playhead"
              style={{
                width: 2,
                height: measure.seek,
                flexShrink: 0,
                backgroundColor: color.white,
              }}
            />
            <div
              style={{
                flexGrow: 1 - shown,
                flexShrink: 0,
                flexBasis: 0,
                height: measure.seek,
              }}
            />
          </div>
        </div>
      </div>
      <text
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.tertiary,
          fontSize: type.size.micro,
          fontFamily: type.mono,
        }}
      >
        {formatTime(duration)}
      </text>
    </div>
  )
}
