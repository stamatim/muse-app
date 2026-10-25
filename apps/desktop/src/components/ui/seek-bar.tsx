import { useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"

import { a11y, seekValueText } from "../../a11y.ts"
import { SEEK_STEP_SECS } from "../../app-keys.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
import { hasUsablePeaks } from "../../file-peaks.ts"
import { focusBorder } from "../../focus-style.ts"
import { formatTime } from "../../player-runtime.ts"
import { FileWaveform } from "./file-waveform.tsx"
import { Tooltip } from "./tooltip.tsx"
import {
  beginDrag,
  endDrag,
  moveDrag,
  paintedTrackBounds,
  ratioFromPointer,
  tooltipLeft,
  type DragState,
} from "../../scrubber.ts"
import { passthrough } from "../../hit.ts"
import { elapsedLabel, PLAYER_SEEK_HIT, PLAYER_SEEK_TRACK, remainingLabel } from "../../player-chrome.ts"
import { stackStyle } from "../../layout.ts"
import { color, measure, radius, type } from "../../theme.ts"

const TOOLTIP_WIDTH = measure.seekTime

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
  const chrome = useChromeFocus()

  const readBounds = () => paintedTrackBounds(renderer, trackRef.current?.id)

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

  // Release the window drag hooks on unmount only. The parent passes a fresh callback every render
  // (the player re-renders at 30 fps), so depending on it would cancel every drag a frame after it starts.
  const onScrubDragRef = useRef(onScrubDrag)
  onScrubDragRef.current = onScrubDrag
  useEffect(() => () => onScrubDragRef.current?.(null, null), [])

  const elapsed = elapsedLabel(positionSecs, duration, drag)
  const remaining = remainingLabel(positionSecs, duration, drag)

  return (
    <div
      {...a11y({
        role: "slider",
        "aria-label": "Seek",
        "aria-valuetext": seekValueText(elapsed, formatTime(duration)),
      })}
      tabIndex={disabled ? undefined : 0}
      testId="seek-scrubber"
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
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
        width: "100%",
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        ...focusBorder(chrome.ring, "transparent", radius.md),
      }}
    >
      <text
        testId="seek-elapsed"
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.mutedForeground,
          fontSize: type.size.micro,
          fontFamily: type.mono,
          ...passthrough,
        }}
      >
        {elapsed}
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
          // While the button is held GPUI keeps routing moves here, so the drag must run here too
          // (the window capture layer covers moves that land elsewhere).
          else if (event.pressedButton == null) finish()
          else applyPointer(event.x, true)
        }}
        onMouseLeave={() => {
          if (dragRef.current.phase === "idle") setHover(null)
        }}
        onMouseUp={finish}
        style={{
          flexGrow: 1,
          // The scrub track never collapses; narrower chrome gives way first.
          minWidth: measure.seekTrackMin,
          height: PLAYER_SEEK_HIT,
          position: "relative",
          display: "flex",
          alignItems: "center",
          cursor: "default",
        }}
      >
        {tip != null && !disabled ? (
          <div
            style={{
              position: "absolute",
              top: 0,
              left: tooltipLeft(tip, bounds?.width ?? 0, TOOLTIP_WIDTH),
              ...passthrough,
            }}
          >
            <Tooltip testId="seek-tooltip" width={TOOLTIP_WIDTH}>
              {formatTime(tip * duration)}
            </Tooltip>
          </div>
        ) : null}
        <div
          style={{
            width: "100%",
            height: PLAYER_SEEK_TRACK,
            borderRadius: radius.full,
            backgroundColor: color.secondary,
            display: "flex",
            flexDirection: "row",
            alignItems: "stretch",
            overflow: "hidden",
            ...passthrough,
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
                ...passthrough,
              }}
            >
              <FileWaveform peaks={peaks} progress={shown} height={PLAYER_SEEK_TRACK} />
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
                ...passthrough,
              }}
            >
              <div
                style={{
                  flexGrow: shown,
                  flexShrink: 0,
                  flexBasis: 0,
                  height: PLAYER_SEEK_TRACK,
                  backgroundColor: color.primary,
                  ...passthrough,
                }}
              />
              <div
                style={{
                  flexGrow: 1 - shown,
                  flexShrink: 0,
                  flexBasis: 0,
                  height: PLAYER_SEEK_TRACK,
                  ...passthrough,
                }}
              />
            </div>
          )}
          <div
            style={{
              width: "100%",
              height: PLAYER_SEEK_TRACK,
              display: "flex",
              flexDirection: "row",
              alignItems: "stretch",
              ...passthrough,
            }}
          >
            <div
              style={{
                flexGrow: shown,
                flexShrink: 0,
                flexBasis: 0,
                height: PLAYER_SEEK_TRACK,
                ...passthrough,
              }}
            />
            <div
              testId="seek-playhead"
              style={{
                width: measure.playhead,
                height: PLAYER_SEEK_TRACK,
                flexShrink: 0,
                backgroundColor: color.foreground,
                ...passthrough,
              }}
            />
            <div
              style={{
                flexGrow: 1 - shown,
                flexShrink: 0,
                flexBasis: 0,
                height: PLAYER_SEEK_TRACK,
                ...passthrough,
              }}
            />
          </div>
        </div>
      </div>
      <text
        testId="seek-remaining"
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.mutedForeground,
          fontSize: type.size.micro,
          fontFamily: type.mono,
          ...passthrough,
        }}
      >
        {remaining}
      </text>
    </div>
  )
}
