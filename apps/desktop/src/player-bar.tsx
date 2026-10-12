import { useEffect, useRef, useState } from "react"
import { formatQualityBadge, trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { CoverArt } from "./components/ui/cover-art.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { formatTime, player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { color, measure, radius, space, stroke } from "./theme.ts"
import {
  WAVE_BARS,
  barHeight,
  geometryFromSamples,
  idleEnvelope,
  paintLivePeaks,
  pulseScale,
  ratioAtX,
  seedEnvelope,
  throttleMs,
  type ScrubGeometry,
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
  const quality = formatQualityBadge({
    bitsPerSample: track?.bitsPerSample,
    sampleRate: snap.sampleRate || track?.sampleRate,
    format: track?.format,
  })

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
        height: measure.player,
        borderWidth: stroke.hairline,
        borderColor: color.border,
        backgroundColor: color.canvas,
        paddingLeft: space[4],
        paddingRight: space[4],
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[4],
      }}
    >
      <div
        style={{
          width: 200,
          flexShrink: 0,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: space[3],
          minWidth: 0,
        }}
      >
        <CoverArt src={coverSrc} size={measure.play} radius={radius.md} />
        <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <Txt size="body" weight="semibold" truncate>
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
          flexGrow: 1,
          minWidth: 0,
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
      </div>

      <div
        style={{
          width: 220,
          flexShrink: 0,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: space[2],
        }}
      >
        <Icon name="volume" color={color.tertiary} size={16} />
        <VolumeScrub value={snap.volume} onSeek={(ratio) => player.setVolume(ratio)} />
        <QualityBadge label={quality} />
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
  const [hover, setHover] = useState<number | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const drag = useRef(false)
  const samples = useRef<{ x: number; ratio: number }[]>([])
  const geometry = useRef<ScrubGeometry | null>(null)
  const lastSeek = useRef(0)
  const previewRef = useRef<number | null>(null)

  const shown = preview ?? hover ?? progress
  const shownSecs = shown * duration

  const applyRatio = (ratio: number, commit: boolean) => {
    const next = Math.min(1, Math.max(0, ratio))
    previewRef.current = next
    setPreview(next)
    setHover(next)
    const now = Date.now()
    if (commit || throttleMs(lastSeek.current, now, 90)) {
      lastSeek.current = now
      onSeek(next)
    }
  }

  const finish = () => {
    if (!drag.current) return
    drag.current = false
    const ratio = previewRef.current
    if (ratio != null) onSeek(ratio)
    setPreview(null)
    previewRef.current = null
    onScrubDrag?.(null, null)
  }

  const fromWindowX = (x: number, fallback?: number) => {
    if (Number.isFinite(x) && geometry.current) return ratioAtX(x, geometry.current)
    return fallback
  }

  const noteSample = (x: number | undefined, ratio: number) => {
    if (x == null || !Number.isFinite(x)) return
    samples.current = [...samples.current.slice(-7), { x, ratio }]
    geometry.current = geometryFromSamples(samples.current) ?? geometry.current
  }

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
      <Txt tone={hover == null && preview == null ? "tertiary" : "accent"} size="micro" style={{ width: 40, flexShrink: 0 }}>
        {formatTime(shownSecs)}
      </Txt>
      <div
        testId="waveform-track"
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.waveformHit,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 1,
          cursor: disabled ? "default" : "ew-resize",
        }}
        onMouseLeave={() => {
          if (!drag.current) setHover(null)
        }}
        onMouseUp={finish}
      >
        {bars.map((magnitude, index) => {
          const ratio = bars.length <= 1 ? 0 : index / (bars.length - 1)
          const played = ratio <= shown
          const head = Math.abs(ratio - shown) < 1 / bars.length
          return (
            <div
              key={index}
              onMouseDown={(event) => {
                if (disabled) return
                drag.current = true
                noteSample(event.x, ratio)
                applyRatio(fromWindowX(event.x ?? 0, ratio) ?? ratio, true)
                onScrubDrag?.(
                  (x) => {
                    if (!drag.current) return
                    const next = fromWindowX(x, previewRef.current ?? ratio)
                    if (next != null) {
                      noteSample(x, next)
                      applyRatio(next, false)
                    }
                  },
                  finish,
                )
              }}
              onMouseEnter={(event) => {
                if (disabled) return
                noteSample(event.x, ratio)
                if (drag.current) applyRatio(fromWindowX(event.x ?? 0, ratio) ?? ratio, false)
                else setHover(ratio)
              }}
              onMouseMove={(event) => {
                if (disabled || !drag.current) return
                const next = fromWindowX(event.x ?? 0, ratio)
                if (next != null) applyRatio(next, false)
              }}
              style={{
                flexGrow: 1,
                height: measure.waveformHit,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: head ? 3 : "100%",
                  maxWidth: head ? 3 : 3,
                  height: head ? measure.waveformHit - 8 : barHeight(magnitude, measure.waveform, pulse),
                  borderRadius: head ? radius.full : 1,
                  backgroundColor: head ? color.white : played ? color.accent : color.overlayStrong,
                }}
              />
            </div>
          )
        })}
      </div>
      <Txt tone="tertiary" size="micro" style={{ width: 40, flexShrink: 0 }}>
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
        width: 72,
        height: measure.iconSm,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1,
        cursor: "pointer",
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
