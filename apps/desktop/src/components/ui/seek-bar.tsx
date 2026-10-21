import { useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"

import { SEEK_STEP_SECS } from "../../app-keys.ts"
import { useChromeFocus } from "../../chrome-focus.ts"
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
const TOOLTIP_TOP = -8
/** Square drag handle on the playhead. Grows while hovered or dragged so it reads as grabbable. */
const HANDLE_WIDTH = 4
const handleHeight = (active: boolean) => (active ? 22 : 16)
const handleLeft = (ratio: number, width: number) =>
  Math.min(Math.max(0, ratio * width - HANDLE_WIDTH / 2), Math.max(0, width - HANDLE_WIDTH))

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

  const readBounds = () =>
    paintedTrackBounds(renderer as { getElementBounds?: (id: number) => number[] | null }, trackRef.current?.id)

  const ratioAt = (x: number | undefined): number | null => {
    if (x == null || !Number.isFinite(x)) return null
    const bounds = readBounds()
    if (!bounds) return null
    return ratioFromPointer(x, bounds)
  }

  const shown = drag ?? progress
  const scrubbing = drag != null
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

  return (
    <div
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
        flexShrink: 0,
        minWidth: measure.seekTime * 2 + GAP.sm * 2 + measure.seekTrackMin,
        ...stackStyle({ direction: "row", gap: "sm", align: "center" }),
        ...focusBorder(chrome.ring, "transparent", radius.sm),
      }}
    >
      <text
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.secondary,
          fontSize: type.size.caption,
          fontFamily: type.mono,
        }}
      >
        {formatTime(drag != null ? shown * duration : positionSecs)}
      </text>
      <div
        ref={trackRef}
        testId="seek-track-box"
        style={{
          flexGrow: 1,
          minWidth: measure.seekTrackMin,
          height: measure.waveformHit,
          position: "relative",
          display: "flex",
          alignItems: "center",
        }}
      >
        {/* Paint only. In gpuix a filled or positioned element blocks hits to whatever is behind it,
            and waveform bars are hundreds of fills, so the hit layer below sits on top of all of them. */}
        <div
          style={{
            width: "100%",
            height: measure.seek,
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
              style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none" }}
            >
              <FileWaveform peaks={peaks} progress={shown} height={measure.seek} />
            </div>
          ) : (
            <div
              style={{
                flexGrow: shown,
                flexShrink: 0,
                flexBasis: 0,
                height: measure.seek,
                backgroundColor: color.accent,
                pointerEvents: "none",
              }}
            />
          )}
        </div>
        {bounds && !disabled ? (
          <div
            testId="seek-handle"
            style={{
              position: "absolute",
              left: handleLeft(shown, bounds.width),
              top: (measure.waveformHit - handleHeight(scrubbing || hover != null)) / 2,
              width: HANDLE_WIDTH,
              height: handleHeight(scrubbing || hover != null),
              backgroundColor: color.white,
              pointerEvents: "none",
            }}
          />
        ) : null}
        {tip != null && !disabled ? (
          <div
            testId="seek-tooltip"
            style={{
              position: "absolute",
              // Clear of the enlarged handle; the toolbar has room above the hit box.
              top: TOOLTIP_TOP,
              left: tooltipLeft(tip, bounds?.width ?? 0, TOOLTIP_WIDTH),
              width: TOOLTIP_WIDTH,
              height: 18,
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
        {/* Hit layer: last child, so it is on top of every painted layer and owns press, drag and hover. */}
        <div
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
            position: "absolute",
            left: 0,
            top: 0,
            width: "100%",
            height: "100%",
            cursor: "default",
          }}
        />
      </div>
      <text
        style={{
          width: measure.seekTime,
          flexShrink: 0,
          color: color.secondary,
          fontSize: type.size.caption,
          fontFamily: type.mono,
        }}
      >
        {formatTime(duration)}
      </text>
    </div>
  )
}
