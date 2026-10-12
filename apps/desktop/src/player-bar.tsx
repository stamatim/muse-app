import { useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { SEEK_STEP_SECS } from "./app-keys.ts"
import { setChromeFocused } from "./chrome-focus.ts"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { focusBorder } from "./focus-style.ts"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { SeekBar } from "./components/ui/seek-bar.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { player, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { paintedTrackBounds, ratioFromPointer } from "./scrubber.ts"
import { color, measure, radius, space, stroke } from "./theme.ts"

const VOL_STEPS = 10
const VOLUME_WIDTH = 72
const VOLUME_ICON = 16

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
  const title = track ? trackTitle(track) : snap.path?.split("/").at(-1) || "Nothing playing"
  const artist = track ? trackArtistLine(track) || "Unknown artist" : snap.path ? "Unknown artist" : "Nothing playing"
  const duration = snap.durationSecs || track?.durationSecs || 0
  const loaded = Boolean(snap.path)
  const progress = duration > 0 ? Math.min(1, snap.positionSecs / duration) : 0
  const silent = snap.outputHost === "silent"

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
            disabled={!loaded}
            onClick={() => player.seek(Math.max(0, snap.positionSecs - SEEK_STEP_SECS))}
          />
          <IconButton
            name={snap.playing ? "pause" : "play"}
            label={snap.playing ? "Pause" : "Play"}
            size="lg"
            tone="accent"
            disabled={!loaded}
            onClick={() => togglePlayback()}
          />
          <IconButton
            name="skipForward"
            label="Forward 10 seconds"
            disabled={!loaded}
            onClick={() => player.seek(Math.min(duration, snap.positionSecs + SEEK_STEP_SECS))}
          />
        </div>

        <SeekBar
          progress={progress}
          duration={duration}
          positionSecs={snap.positionSecs}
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

function VolumeScrub({
  value,
  onSeek,
}: {
  value: number
  onSeek: (ratio: number) => void
}) {
  const { renderer } = useGpuix()
  const trackRef = useRef<PublicInstance>(null)
  const [focused, setFocused] = useState(false)

  const applyX = (x: number | undefined) => {
    if (x == null) return
    const bounds = paintedTrackBounds(
      renderer as { getElementBounds?: (id: number) => number[] | null },
      trackRef.current?.id,
    )
    if (!bounds) return
    onSeek(ratioFromPointer(x, bounds))
  }

  return (
    <div
      ref={trackRef}
      testId="volume-scrubber"
      tabIndex={0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") onSeek(Math.max(0, value - 0.1))
        if (key === "right") onSeek(Math.min(1, value + 0.1))
        if (key === "home") onSeek(0)
        if (key === "end") onSeek(1)
      }}
      onMouseDown={(event) => applyX(event.x)}
      style={{
        width: VOLUME_WIDTH,
        height: measure.iconSm,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1,
        cursor: "default",
        flexShrink: 0,
        borderRadius: radius.sm,
        ...focusBorder(focused),
      }}
    >
      {Array.from({ length: VOL_STEPS }, (_, i) => {
        const ratio = (i + 0.5) / VOL_STEPS
        const on = ratio <= value + 1 / (VOL_STEPS * 2)
        return (
          <div
            key={i}
            style={{
              flexGrow: 1,
              height: on ? 12 : 8,
              borderRadius: 1,
              backgroundColor: on ? color.accent : color.overlayStrong,
              pointerEvents: "none",
            }}
          />
        )
      })}
    </div>
  )
}
