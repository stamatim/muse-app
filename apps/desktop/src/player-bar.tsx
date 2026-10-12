import { useWindowSize } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { CoverArt } from "./components/ui/cover-art.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { formatTime, player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { color, measure, radius, space, stroke } from "./theme.ts"
import {
  VOLUME_ICON,
  VOLUME_WIDTH,
  WAVE_BARS,
  WAVEFORM_TIME_COL,
  barHeight,
  displayRatio,
  idleEnvelope,
  paintLivePeaks,
  pulseScale,
  ratioAtX,
  seedEnvelope,
  shouldBeginDrag,
  shouldSettle,
  waveformGeometry,
} from "./waveform.ts"

const VOL_STEPS = 10

export function PlayerBar({
  tracks,
  coverSrc,
  onPlayingPath,
  onScrubDrag,
}: {
  tracks: TrackRecord[]
  coverSrc?: string | null
  onPlayingPath?: (path: string | null, playing: boolean) => void
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
}) {
  const [snap, setSnap] = useState<JsPlayerSnapshot>(() => player.snapshot())
  const [nowMs, setNowMs] = useState(() => Date.now())
  const onPlayingPathRef = useRef(onPlayingPath)
  onPlayingPathRef.current = onPlayingPath
  const cacheRef = useRef<{ path: string; bars: number[] }>({ path: "", bars: idleEnvelope() })

  useEffect(() => {
    const id = setInterval(() => {
      const next = player.snapshot()
      setSnap(next)
      setNowMs(Date.now())
      onPlayingPathRef.current?.(next.path ?? null, next.playing)
    }, 33)
    return () => clearInterval(id)
  }, [])

  const track = tracks.find((entry) => entry.path === snap.path) ?? null
  const title = track ? trackTitle(track) : snap.path?.split("/").at(-1) || "Nothing playing"
  const artist = track ? trackArtistLine(track) || "Unknown artist" : snap.path ? "Unknown artist" : "Select a track, then play"
  const duration = snap.durationSecs || track?.durationSecs || 0
  const progress = duration > 0 ? Math.min(1, snap.positionSecs / duration) : 0
  const silent = snap.outputHost === "silent"

  if (snap.path && cacheRef.current.path !== snap.path) {
    cacheRef.current = { path: snap.path, bars: seedEnvelope(snap.path) }
  }
  if (!snap.path && cacheRef.current.path) {
    cacheRef.current = { path: "", bars: idleEnvelope() }
  }
  if (snap.path && snap.playing) {
    cacheRef.current = {
      path: snap.path,
      bars: paintLivePeaks(cacheRef.current.bars, snap.visualizer.waveform, progress),
    }
  }

  const pulse = pulseScale(snap.playing, nowMs)
  const bars = snap.path ? cacheRef.current.bars : idleEnvelope(WAVE_BARS, pulse)

  return (
    <div
      style={{
        flexShrink: 0,
        paddingLeft: space[4],
        paddingRight: space[4],
        paddingTop: measure.playerWrap,
        paddingBottom: measure.playerWrap,
        backgroundColor: color.canvas,
      }}
    >
      <div
        style={{
          height: measure.player,
          minHeight: measure.player,
          maxHeight: measure.player,
          paddingLeft: space[4],
          paddingRight: space[4],
          borderRadius: radius.full,
          backgroundColor: color.raised,
          borderWidth: stroke.hairline,
          borderColor: color.borderStrong,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: space[4],
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: measure.playerCover + space[3] + measure.playerTitle,
            flexShrink: 0,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: space[3],
            minWidth: 0,
          }}
        >
          <CoverArt src={coverSrc} size={measure.playerCover} radius={radius.full} />
          <div style={{ width: measure.playerTitle, flexShrink: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
            <Txt size="body" weight="medium" truncate>
              {title}
            </Txt>
            <Txt tone="tertiary" size="micro" truncate>
              {artist}
              {silent ? " · silent output" : ""}
            </Txt>
          </div>
        </div>

        <div
          style={{
            flexShrink: 0,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: space[2],
          }}
        >
          <IconButton
            name="skipBack"
            label="Back 10 seconds"
            onClick={() => snap.path && player.seek(Math.max(0, snap.positionSecs - 10))}
          />
          <IconButton
            name={snap.playing ? "pause" : "play"}
            label={snap.playing ? "Pause" : "Play"}
            size="lg"
            tone="accent"
            disabled={!snap.path}
            onClick={() => togglePlayback()}
          />
          <IconButton
            name="skipForward"
            label="Forward 10 seconds"
            onClick={() => snap.path && player.seek(Math.min(duration, snap.positionSecs + 10))}
          />
        </div>

        <WaveformScrubber
          bars={bars}
          progress={progress}
          duration={duration}
          positionSecs={snap.positionSecs}
          pulse={pulse}
          disabled={!snap.path || duration <= 0}
          onSeek={(ratio) => duration > 0 && player.seek(ratio * duration)}
          onScrubDrag={onScrubDrag}
        />

        <div
          style={{
            flexShrink: 0,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: space[2],
          }}
        >
          <Icon name="volume" color={color.tertiary} size={VOLUME_ICON} />
          <VolumeScrub value={snap.volume} onSeek={(ratio) => player.setVolume(ratio)} />
        </div>
      </div>
    </div>
  )
}

function WaveformScrubber({
  bars,
  progress,
  duration,
  positionSecs,
  pulse,
  disabled,
  onSeek,
  onScrubDrag,
}: {
  bars: number[]
  progress: number
  duration: number
  positionSecs: number
  pulse: number
  disabled: boolean
  onSeek: (ratio: number) => void
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
}) {
  const win = useWindowSize({ intervalMs: 200 })
  const [hover, setHover] = useState<number | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const phase = useRef<"idle" | "armed" | "dragging" | "settling">("idle")
  const previewRef = useRef<number | null>(null)
  const startX = useRef(0)
  const geo = waveformGeometry(win.width)

  const shown = displayRatio(preview, hover, progress)
  const shownSecs = shown * duration
  const canMap = geo.width > 16

  const ratioFromX = (x: number | undefined): number | null => {
    if (x == null || !Number.isFinite(x) || !canMap) return null
    return ratioAtX(x, geo)
  }

  const finish = () => {
    if (phase.current === "idle") return
    const ratio = previewRef.current
    if (phase.current === "dragging" && ratio != null) onSeek(ratio)
    phase.current = "settling"
    setDragging(false)
    onScrubDrag?.(null, null)
  }

  useEffect(() => {
    if (phase.current !== "settling" || preview == null) return
    if (shouldSettle(preview, progress)) {
      phase.current = "idle"
      previewRef.current = null
      setPreview(null)
    }
  }, [progress, preview])

  useEffect(() => () => onScrubDrag?.(null, null), [onScrubDrag])

  return (
    <div
      tabIndex={0}
      testId="waveform-scrubber"
      onKeyDown={(event) => {
        if (disabled) return
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") onSeek(Math.max(0, (positionSecs - 5) / duration))
        else if (key === "right") onSeek(Math.min(1, (positionSecs + 5) / duration))
        else if (key === "home") onSeek(0)
        else if (key === "end") onSeek(1)
      }}
      style={{
        flexGrow: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
      }}
    >
      <Txt
        tone={hover == null && preview == null ? "tertiary" : "accent"}
        size="micro"
        style={{ width: WAVEFORM_TIME_COL, flexShrink: 0 }}
      >
        {formatTime(shownSecs)}
      </Txt>
      <div
        testId="waveform-track"
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.waveformHit,
          paddingTop: 2,
          paddingBottom: 2,
          position: "relative",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 1,
          cursor: disabled ? "default" : dragging ? "ew-resize" : "default",
        }}
        onMouseDown={(event) => {
          if (disabled) return
          const ratio = ratioFromX(event.x) ?? progress
          startX.current = event.x ?? 0
          phase.current = "armed"
          previewRef.current = ratio
          setPreview(ratio)
          setHover(ratio)
          onSeek(ratio)
          onScrubDrag?.(
            (x) => {
              if (phase.current === "idle" || phase.current === "settling") return
              if (phase.current === "armed" && shouldBeginDrag(startX.current, x)) {
                phase.current = "dragging"
                setDragging(true)
              }
              if (phase.current !== "dragging") return
              const next = ratioFromX(x)
              if (next == null) return
              previewRef.current = next
              setPreview(next)
              setHover(next)
            },
            finish,
          )
        }}
        onMouseMove={(event) => {
          if (disabled || event.x == null) return
          if (phase.current === "idle") setHover(ratioFromX(event.x))
        }}
        onMouseLeave={() => {
          if (phase.current === "idle") setHover(null)
        }}
        onMouseUp={finish}
      >
        {bars.map((magnitude, index) => {
          const ratio = bars.length <= 1 ? 0 : index / (bars.length - 1)
          const played = ratio <= shown
          return (
            <div
              key={index}
              style={{
                flexGrow: 1,
                height: measure.waveformHit,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                pointerEvents: "none",
              }}
            >
              <div
                style={{
                  width: "100%",
                  maxWidth: 3,
                  height: barHeight(magnitude, measure.waveform, pulse),
                  borderRadius: 1,
                  backgroundColor: played ? color.accent : color.overlayStrong,
                }}
              />
            </div>
          )
        })}
        <div
          testId="waveform-playhead"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <div style={{ width: `${shown * 100}%`, height: 1, flexShrink: 0 }} />
          <div
            style={{
              width: 1,
              height: "100%",
              backgroundColor: color.white,
              flexShrink: 0,
            }}
          />
          <div
            style={{
              width: 6,
              height: 6,
              marginLeft: -3,
              borderRadius: radius.full,
              backgroundColor: color.white,
              flexShrink: 0,
            }}
          />
        </div>
      </div>
      <Txt tone="tertiary" size="micro" style={{ width: WAVEFORM_TIME_COL, flexShrink: 0 }}>
        {formatTime(duration)}
      </Txt>
    </div>
  )
}

function VolumeScrub({
  value,
  onSeek,
}: {
  value: number
  onSeek: (ratio: number) => void
}) {
  return (
    <div
      testId="volume-scrubber"
      style={{
        width: VOLUME_WIDTH,
        height: measure.iconSm,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1,
        cursor: "default",
        flexShrink: 0,
      }}
    >
      {Array.from({ length: VOL_STEPS }, (_, i) => {
        const ratio = (i + 0.5) / VOL_STEPS
        const on = ratio <= value + 1 / (VOL_STEPS * 2)
        return (
          <div
            key={i}
            onMouseDown={() => onSeek(ratio)}
            style={{
              flexGrow: 1,
              height: on ? 8 : 4,
              borderRadius: 1,
              backgroundColor: on ? color.accent : color.overlayStrong,
            }}
          />
        )
      })}
    </div>
  )
}
