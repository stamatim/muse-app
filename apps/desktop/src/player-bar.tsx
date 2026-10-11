import { useEffect, useRef, useState } from "react"
import { formatQualityBadge, trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { formatTime, player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { color, measure, radius, space, stroke } from "./theme.ts"
import {
  WAVE_BARS,
  barHeight,
  idleEnvelope,
  paintLivePeaks,
  pulseScale,
  seedEnvelope,
} from "./waveform.ts"

const VOL_STEPS = 10

export function PlayerBar({
  tracks,
  onPlayingPath,
}: {
  tracks: TrackRecord[]
  onPlayingPath?: (path: string | null, playing: boolean) => void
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
        <div
          style={{
            width: measure.play,
            height: measure.play,
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <Icon name={snap.playing ? "pause" : "play"} color={snap.playing ? color.accent : color.muted} size={14} />
        </div>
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
          size={measure.play}
          iconSize={16}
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
        />
      </div>

      <div
        style={{
          width: 200,
          flexShrink: 0,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: space[2],
        }}
      >
        <Icon name="volume" color={color.tertiary} size={14} />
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
}: {
  bars: number[]
  progress: number
  duration: number
  positionSecs: number
  pulse: number
  disabled: boolean
  onSeek: (ratio: number) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const hoverSecs = hover == null ? positionSecs : hover * duration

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
      <Txt tone={hover == null ? "tertiary" : "accent"} size="micro" style={{ width: 36, flexShrink: 0 }}>
        {formatTime(hoverSecs)}
      </Txt>
      <div
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.waveform + 8,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 1,
          cursor: disabled ? "default" : "pointer",
        }}
        onMouseLeave={() => setHover(null)}
      >
        {bars.map((magnitude, index) => {
          const ratio = bars.length <= 1 ? 0 : index / (bars.length - 1)
          const played = ratio <= progress
          return (
            <div
              key={index}
              onMouseDown={() => {
                if (!disabled) onSeek(ratio)
              }}
              onMouseEnter={() => {
                if (!disabled) setHover(ratio)
              }}
              style={{
                flexGrow: 1,
                height: measure.waveform,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: "100%",
                  maxWidth: 3,
                  height: barHeight(magnitude, measure.waveform, pulse),
                  borderRadius: 1,
                  backgroundColor: played ? color.accent : color.overlayStrong,
                  opacity: hover != null && Math.abs(ratio - hover) < 1 / bars.length ? 1 : played ? 1 : 0.85,
                }}
              />
            </div>
          )
        })}
      </div>
      <Txt tone="tertiary" size="micro" style={{ width: 36, flexShrink: 0 }}>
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
        height: 18,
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
              height: on ? 6 : 3,
              borderRadius: 1,
              backgroundColor: on ? color.accent : color.overlayStrong,
            }}
          />
        )
      })}
    </div>
  )
}
