import { useEffect, useRef, useState } from "react"
import type { TrackRecord } from "@muse/domain"

import { Icon } from "./components/ui/icon.tsx"
import { formatTime, player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { C, FONT } from "./theme.ts"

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
        borderWidth: 1,
        borderColor: C.border,
        backgroundColor: "#161412",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Visualizer snap={snap} mode={mode} />
      <div
        style={{
          height: 72,
          paddingLeft: 16,
          paddingRight: 16,
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
        }}
      >
        <div
          onClick={() => setMode(mode === "spectrum" ? "wave" : mode === "wave" ? "meters" : "spectrum")}
          style={{
            width: 64,
            height: 44,
            borderRadius: 8,
            backgroundColor: C.raised,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <text style={{ color: C.accent, fontSize: 10, fontFamily: FONT, fontWeight: 700 }}>
            {mode.toUpperCase()}
          </text>
        </div>

        <div style={{ width: 180, flexShrink: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <text style={{ color: C.text, fontSize: 13, fontFamily: FONT, fontWeight: 650 }}>{title}</text>
          <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT }}>
            {artist}
            {silent ? " · silent output" : snap.sampleRate ? ` · ${snap.sampleRate / 1000} kHz` : ""}
          </text>
        </div>

        <IconButton
          name="skipBack"
          onClick={() => snap.path && player.seek(Math.max(0, snap.positionSecs - 10))}
        />
        <div
          onClick={() => togglePlayback()}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: C.accent,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            opacity: snap.path ? 1 : 0.4,
          }}
        >
          <Icon name={snap.playing ? "pause" : "play"} color={C.onAccent} size={16} />
        </div>
        <IconButton
          name="skipForward"
          onClick={() => snap.path && player.seek(Math.min(duration, snap.positionSecs + 10))}
        />

        <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT, width: 36 }}>
          {formatTime(snap.positionSecs)}
        </text>
        <Scrub
          steps={SEEK_STEPS}
          value={progress}
          onSeek={(ratio) => duration > 0 && player.seek(ratio * duration)}
        />
        <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT, width: 36 }}>
          {formatTime(duration)}
        </text>

        <Icon name="volume" color={C.tertiary} size={14} />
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
        height: 96,
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 8,
        paddingBottom: 4,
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
                borderRadius: 1,
                backgroundColor: waveColor(index, wave.length, Math.abs(value)),
              }}
            />
          </div>
        ))
      ) : (
        spectrum.map((value, index) => {
          const peak = peaks[index] ?? value
          const color = spectrumColor(index, spectrum.length, value)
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
                <div style={{ width: 3, height: 2, backgroundColor: `${C.text}55`, marginBottom: Math.max(0, ph - h) }} />
                <div style={{ width: 3, height: h, borderRadius: 1, backgroundColor: color }} />
              </div>
              <div style={{ width: 3, height: 2, backgroundColor: C.ghost }} />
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
                <div style={{ width: 3, height: h, borderRadius: 1, backgroundColor: color }} />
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
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}>
      <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT, width: 12 }}>{label}</text>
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
                backgroundColor: on ? (hot ? C.danger : C.accent) : C.overlayStrong,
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
              backgroundColor: on ? C.accent : C.overlayStrong,
            }}
          />
        )
      })}
    </div>
  )
}

function IconButton({ name, onClick }: { name: "skipBack" | "skipForward"; onClick: () => void }) {
  return (
    <div
      onClick={onClick}
      style={{
        width: 28,
        height: 28,
        borderRadius: 14,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        hover: { backgroundColor: C.overlay },
      }}
    >
      <Icon name={name} color={C.secondary} size={14} />
    </div>
  )
}

function spectrumColor(index: number, total: number, intensity: number): string {
  const t = total <= 1 ? 0 : index / (total - 1)
  const mix = (a: number, b: number) => a + (b - a) * t
  const dim = 0.4 + Math.min(1, intensity) * 0.6
  const r = Math.round(mix(0xd4, 0xf0) * dim)
  const g = Math.round(mix(0x78, 0xd6) * dim)
  const b = Math.round(mix(0x4a, 0xb8) * dim)
  const hex = (value: number) => Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0")
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

function waveColor(index: number, total: number, intensity: number): string {
  return spectrumColor(index, total, Math.max(0.35, intensity))
}
