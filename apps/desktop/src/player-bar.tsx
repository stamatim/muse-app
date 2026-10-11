import { useEffect, useRef, useState } from "react"
import type { TrackRecord } from "@muse/domain"

import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { formatTime, player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { color, measure, radius, space, stroke, visColor } from "./theme.ts"

type VisMode = "spectrum" | "wave" | "meters"

const SEEK_STEPS = 48
const VOL_STEPS = 10

export function PlayerBar({
  tracks,
  onPlayingPath,
}: {
  tracks: TrackRecord[]
  onPlayingPath?: (path: string | null, playing: boolean) => void
}) {
  const [snap, setSnap] = useState<JsPlayerSnapshot>(() => player.snapshot())
  const [mode, setMode] = useState<VisMode>("spectrum")
  const onPlayingPathRef = useRef(onPlayingPath)
  onPlayingPathRef.current = onPlayingPath

  useEffect(() => {
    const id = setInterval(() => {
      const next = player.snapshot()
      setSnap(next)
      onPlayingPathRef.current?.(next.path ?? null, next.playing)
    }, 33)
    return () => clearInterval(id)
  }, [])

  const track = tracks.find((entry) => entry.path === snap.path) ?? null
  const title = track?.title?.trim() || snap.path?.split("/").at(-1) || "Nothing playing"
  const artist = track?.artist?.trim() || (snap.path ? "Unknown artist" : "Select a track, then play")
  const duration = snap.durationSecs || track?.durationSecs || 0
  const progress = duration > 0 ? Math.min(1, snap.positionSecs / duration) : 0
  const silent = snap.outputHost === "silent"

  return (
    <div
      style={{
        flexShrink: 0,
        borderWidth: stroke.hairline,
        borderColor: color.border,
        backgroundColor: color.canvas,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Visualizer snap={snap} mode={mode} />
      <div
        style={{
          height: measure.player,
          paddingLeft: space[4],
          paddingRight: space[4],
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: space[3],
        }}
      >
        <div
          onClick={() => setMode(mode === "spectrum" ? "wave" : mode === "wave" ? "meters" : "spectrum")}
          style={{
            width: 64,
            height: 44,
            borderRadius: radius.md,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            hover: { backgroundColor: color.overlayStrong },
          }}
        >
          <Txt tone="accent" size="micro" weight="bold">
            {mode.toUpperCase()}
          </Txt>
        </div>

        <div style={{ width: 180, flexShrink: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <Txt size="body" weight="semibold">
            {title}
          </Txt>
          <Txt tone="tertiary" size="micro">
            {artist}
            {silent ? " · silent output" : snap.sampleRate ? ` · ${snap.sampleRate / 1000} kHz` : ""}
          </Txt>
        </div>

        <IconButton
          name="skipBack"
          onClick={() => snap.path && player.seek(Math.max(0, snap.positionSecs - 10))}
        />
        <IconButton
          name={snap.playing ? "pause" : "play"}
          size={measure.play}
          iconSize={16}
          tone="accent"
          disabled={!snap.path}
          onClick={() => togglePlayback()}
        />
        <IconButton
          name="skipForward"
          onClick={() => snap.path && player.seek(Math.min(duration, snap.positionSecs + 10))}
        />

        <Txt tone="tertiary" size="micro" style={{ width: 36 }}>
          {formatTime(snap.positionSecs)}
        </Txt>
        <Scrub
          steps={SEEK_STEPS}
          value={progress}
          onSeek={(ratio) => duration > 0 && player.seek(ratio * duration)}
        />
        <Txt tone="tertiary" size="micro" style={{ width: 36 }}>
          {formatTime(duration)}
        </Txt>

        <Icon name="volume" color={color.tertiary} size={14} />
        <Scrub
          steps={VOL_STEPS}
          value={snap.volume}
          width={72}
          onSeek={(ratio) => player.setVolume(ratio)}
        />
      </div>
    </div>
  )
}

function Visualizer({ snap, mode }: { snap: JsPlayerSnapshot; mode: VisMode }) {
  const spectrum = snap.visualizer.spectrum
  const peaks = snap.visualizer.peaks
  const wave = snap.visualizer.waveform
  return (
    <div
      style={{
        height: measure.visualizer,
        paddingLeft: space[4],
        paddingRight: space[4],
        paddingTop: space[2],
        paddingBottom: space[1],
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
      }}
    >
      {mode === "meters" ? (
        <Meters left={snap.visualizer.peakL} right={snap.visualizer.peakR} />
      ) : mode === "wave" ? (
        wave.map((value, index) => (
          <div
            key={`w${index}`}
            style={{
              flexGrow: 1,
              height: 80,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <div
              style={{
                width: 2,
                height: Math.max(2, Math.abs(value) * 70),
                borderRadius: radius.sm,
                backgroundColor: visColor(Math.max(0.28, Math.abs(value))),
              }}
            />
          </div>
        ))
      ) : (
        spectrum.map((value, index) => {
          const peak = peaks[index] ?? value
          const tone = visColor(value)
          const h = Math.max(3, value * 38)
          const ph = Math.max(h + 2, peak * 38)
          return (
            <div
              key={`s${index}`}
              style={{
                flexGrow: 1,
                height: 80,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 1,
              }}
            >
              <div
                style={{
                  height: 38,
                  width: "100%",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    width: 3,
                    height: 2,
                    backgroundColor: color.secondary,
                    opacity: 0.45,
                    marginBottom: Math.max(0, ph - h),
                  }}
                />
                <div style={{ width: 3, height: h, borderRadius: 1, backgroundColor: tone }} />
              </div>
              <div style={{ width: 3, height: 2, backgroundColor: color.muted }} />
              <div
                style={{
                  height: 38,
                  width: "100%",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-start",
                  alignItems: "center",
                }}
              >
                <div style={{ width: 3, height: h, borderRadius: 1, backgroundColor: tone }} />
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}

function Meters({ left, right }: { left: number; right: number }) {
  return (
    <div style={{ flexGrow: 1, display: "flex", flexDirection: "row", gap: 18, justifyContent: "center" }}>
      <Meter label="L" value={left} />
      <Meter label="R" value={right} />
    </div>
  )
}

function Meter({ label, value }: { label: string; value: number }) {
  const leds = 18
  const lit = Math.round(Math.min(1, value) * leds)
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
      <Txt tone="tertiary" size="micro" style={{ width: 12 }}>
        {label}
      </Txt>
      <div style={{ display: "flex", flexDirection: "row", gap: 3, alignItems: "flex-end", height: 64 }}>
        {Array.from({ length: leds }, (_, i) => {
          const on = i < lit
          const hot = i > leds - 4
          return (
            <div
              key={i}
              style={{
                width: 8,
                height: 8 + i * 2,
                borderRadius: 2,
                backgroundColor: on ? (hot ? color.white : color.accent) : color.overlayStrong,
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

function Scrub({
  steps,
  value,
  onSeek,
  width,
}: {
  steps: number
  value: number
  onSeek: (ratio: number) => void
  width?: number
}) {
  return (
    <div
      style={{
        flexGrow: width ? 0 : 1,
        width,
        height: 18,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1,
        cursor: "pointer",
      }}
    >
      {Array.from({ length: steps }, (_, i) => {
        const ratio = (i + 0.5) / steps
        const on = ratio <= value + 1 / (steps * 2)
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
