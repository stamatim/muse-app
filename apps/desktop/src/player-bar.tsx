import { motion as Motion, useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { useChromeFocus } from "./chrome-focus.ts"
import { BarVisualizer } from "./components/ui/bar-visualizer.tsx"
import { Button } from "./components/ui/button.tsx"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { FileWaveform } from "./components/ui/file-waveform.tsx"
import { QueuePanel } from "./components/ui/queue-panel.tsx"
import { focusBorder } from "./focus-style.ts"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { SeekBar } from "./components/ui/seek-bar.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { peaksForPath } from "./file-peaks.ts"
import { repeatLabel, trackEnded, type RepeatMode } from "./play-queue.ts"
import { player, requestFilePeaks, cancelFilePeaks, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { paintedTrackBounds, ratioFromPointer } from "./scrubber.ts"
import { EDGE_INSET, GAP, stackStyle } from "./layout.ts"
import { overlayEnter, prefersReducedMotion } from "./press-paint.ts"
import { color, measure, radius, stroke } from "./theme.ts"
import { HStack, VStack } from "./components/ui/stack.tsx"

const VOL_STEPS = 10
const VOLUME_WIDTH = 72
const VOLUME_ICON = 16

/** Everything that never shrinks: transport, seek (times + its minimum track), volume cluster, cover. */
const TRANSPORT = measure.icon * 2 + measure.play + GAP.sm * 2
const VOLUME_CLUSTER = VOLUME_ICON + VOLUME_WIDTH + measure.iconSm * 3 + GAP.sm * 4
const SEEK_MIN = measure.seekTime * 2 + GAP.sm * 2 + measure.seekTrackMin
/** Narrowest main column the compact toolbar fits: cover only, no title, no mini visualizer. */
export const PLAYER_COMPACT_MIN =
  EDGE_INSET * 2 + GAP.lg * 3 + measure.playerCover + TRANSPORT + SEEK_MIN + VOLUME_CLUSTER
/** Below this the title and mini visualizer give their room to the seek bar. */
export const PLAYER_FULL_MIN = PLAYER_COMPACT_MIN + GAP.md + 80 + GAP.lg + measure.visMini

export function PlayerBar({
  tracks,
  coverSrc,
  coverLoading,
  expanded,
  upcoming,
  shuffle,
  repeat,
  onToggleExpand,
  onReveal,
  onStart,
  onPrev,
  onNext,
  onShuffle,
  onRepeat,
  onQueueMove,
  onQueueRemove,
  onQueueClear,
  onQueueJump,
  onPlayingPath,
  onTrackEnded,
  onScrubDrag,
  compact,
  cardMaxHeight,
}: {
  /** Tallest the floating now-playing card may be; it scrolls inside past this. */
  cardMaxHeight?: number
  /** Main column is narrower than `PLAYER_FULL_MIN`: drop the title text and mini visualizer. */
  compact?: boolean
  tracks: TrackRecord[]
  coverSrc?: string | null
  coverLoading?: boolean
  expanded?: boolean
  upcoming?: string[]
  shuffle?: boolean
  repeat?: RepeatMode
  onToggleExpand?: () => void
  onReveal?: () => void
  /** Play with nothing loaded: start the selected track or the queue. Absent = nothing to start. */
  onStart?: () => void
  onPrev?: () => void
  onNext?: () => void
  onShuffle?: () => void
  onRepeat?: () => void
  onQueueMove?: (index: number, delta: number) => void
  onQueueRemove?: (index: number) => void
  onQueueClear?: () => void
  onQueueJump?: (index: number) => void
  onPlayingPath?: (path: string | null, playing: boolean) => void
  onTrackEnded?: (path: string) => void
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
}) {
  const [snap, setSnap] = useState<JsPlayerSnapshot>(() => player.snapshot())
  const [nowMs, setNowMs] = useState(() => Date.now())
  const onPlayingPathRef = useRef(onPlayingPath)
  const onTrackEndedRef = useRef(onTrackEnded)
  const prevSnap = useRef(snap)
  onPlayingPathRef.current = onPlayingPath
  onTrackEndedRef.current = onTrackEnded

  useEffect(() => {
    const id = setInterval(() => {
      const next = player.snapshot()
      if (trackEnded(prevSnap.current, next) && next.path) onTrackEndedRef.current?.(next.path)
      if (next.path) requestFilePeaks(next.path)
      else if (prevSnap.current.path) cancelFilePeaks()
      prevSnap.current = next
      setSnap(next)
      setNowMs(Date.now())
      onPlayingPathRef.current?.(next.path ?? null, next.playing)
    }, 33)
    return () => clearInterval(id)
  }, [])

  const track = tracks.find((entry) => entry.path === snap.path) ?? null
  const title = track ? trackTitle(track) : snap.path?.split("/").at(-1) || "Nothing playing"
  const artist = track ? trackArtistLine(track) || "Unknown artist" : snap.path ? "Unknown artist" : ""
  const duration = snap.durationSecs || track?.durationSecs || 0
  const loaded = Boolean(snap.path)
  const progress = duration > 0 ? Math.min(1, snap.positionSecs / duration) : 0
  const silent = snap.outputHost === "silent"
  const spectrum = snap.visualizer.spectrum
  const filePeaks = peaksForPath(snap.path, snap.filePeaksPath, snap.filePeaks)
  const expandEnter = overlayEnter(prefersReducedMotion())

  return (
    <VStack
      gap="none"
      style={{
        flexShrink: 0,
        position: "relative",
        backgroundColor: color.canvas,
      }}
    >
      {expanded && (loaded || (upcoming?.length ?? 0) > 0) ? (
        <Motion.div
          initial={expandEnter.initial}
          animate={expandEnter.animate}
          transition={expandEnter.transition}
          // Floats over the list above the docked toolbar instead of taking layout height, so
          // opening it never squeezes the track list out of the window.
          style={{
            position: "absolute",
            left: 0,
            bottom: measure.player,
            width: "100%",
            paddingLeft: GAP.lg,
            paddingRight: GAP.lg,
            paddingTop: measure.playerWrap,
            paddingBottom: measure.playerWrap,
          }}
        >
        <div
          testId="now-playing"
          style={{
            minHeight: measure.nowPlaying,
            maxHeight: cardMaxHeight != null ? Math.max(measure.nowPlaying, cardMaxHeight - measure.playerWrap * 2) : undefined,
            overflow: "scroll",
            paddingTop: GAP.lg,
            paddingBottom: GAP.lg,
            paddingLeft: GAP.lg,
            paddingRight: GAP.lg,
            borderRadius: radius.lg,
            backgroundColor: color.raised,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            ...stackStyle({ direction: "column", gap: "lg" }),
          }}
        >
          <HStack gap="lg">
            <CoverArt src={coverSrc} loading={coverLoading} size={measure.cover} radius={radius.md} />
            <VStack gap="sm" grow>
              <Txt size="title" weight="semibold" truncate>
                {title}
              </Txt>
              <Txt tone="tertiary" size="caption" truncate>
                {artist}
                {silent ? " · silent output" : ""}
              </Txt>
              <BarVisualizer
                testId="now-playing-visualizer"
                spectrum={spectrum}
                playing={snap.playing}
                loaded={loaded}
                nowMs={nowMs}
                width={measure.visualizer}
                height={48}
              />
              {filePeaks ? (
                <FileWaveform
                  testId="now-playing-waveform"
                  peaks={filePeaks}
                  progress={progress}
                  height={measure.fileWave}
                />
              ) : null}
              {onReveal ? (
                <div style={{ alignSelf: "flex-start" }}>
                  <Button size="sm" variant="outline" onClick={onReveal}>
                    Reveal in Finder
                  </Button>
                </div>
              ) : null}
            </VStack>
          </HStack>
          <QueuePanel
            now={track}
            upcoming={upcoming ?? []}
            lookup={(path) => tracks.find((entry) => entry.path === path) ?? null}
            onPlayIndex={onQueueJump}
            onMove={(index, delta) => onQueueMove?.(index, delta)}
            onRemove={(index) => onQueueRemove?.(index)}
            onClear={() => onQueueClear?.()}
          />
        </div>
        </Motion.div>
      ) : null}

      <HStack
        gap="lg"
        style={{
          height: measure.player,
          minHeight: measure.player,
          maxHeight: measure.player,
          // Docked edge to edge: one line on top, content on the main column's spine.
          paddingLeft: EDGE_INSET,
          paddingRight: EDGE_INSET,
          backgroundColor: color.raised,
          borderTopWidth: stroke.hairline,
          borderColor: color.border,
        }}
      >
        {/* The title gives way first (shrinks, then drops in compact); the seek bar keeps its minimum track. */}
        <div
          style={{
            maxWidth: measure.playerCover + GAP.md + measure.playerTitle,
            flexShrink: 1,
            flexGrow: 0,
            ...stackStyle({ direction: "row", gap: "md", align: "center" }),
            minWidth: measure.playerCover,
          }}
        >
          <div testId="player-cover" onClick={loaded ? onToggleExpand : undefined} style={{ cursor: "default", flexShrink: 0 }}>
            <CoverArt src={coverSrc} loading={coverLoading} size={measure.playerCover} radius={0} />
          </div>
          {compact ? null : (
            <div style={{ maxWidth: measure.playerTitle, flexShrink: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
              <Txt size="body" weight="medium" truncate>
                {title}
              </Txt>
              {loaded ? (
                <Txt tone="tertiary" size="micro" truncate>
                  {artist}
                  {silent ? " · silent output" : ""}
                </Txt>
              ) : null}
            </div>
          )}
        </div>

        {compact ? null : (
          <BarVisualizer
            spectrum={spectrum}
            playing={snap.playing}
            loaded={loaded}
            nowMs={nowMs}
            width={measure.visMini}
            height={measure.visMiniH}
          />
        )}

        <HStack gap="sm" style={{ flexShrink: 0 }}>
          {/* The transport cluster is round so it reads as one group; the rest of the toolbar stays square. */}
          <IconButton
            name="skipBack"
            label="Previous"
            tone="muted"
            disabled={!loaded && !(upcoming?.length ?? 0)}
            onClick={onPrev}
          />
          <IconButton
            name={snap.playing ? "pause" : "play"}
            label={snap.playing ? "Pause" : "Play"}
            size="lg"
            tone="accent"
            disabled={!loaded && !onStart}
            onClick={() => (loaded ? togglePlayback() : onStart?.())}
          />
          <IconButton
            name="skipForward"
            label="Next"
            tone="muted"
            disabled={!loaded && !(upcoming?.length ?? 0)}
            onClick={onNext}
          />
        </HStack>

        <SeekBar
          progress={progress}
          duration={duration}
          positionSecs={snap.positionSecs}
          disabled={!snap.path || duration <= 0}
          peaks={filePeaks}
          onSeek={(ratio) => duration > 0 && player.seek(ratio * duration)}
          onScrubDrag={onScrubDrag}
        />

        <HStack gap="sm" style={{ flexShrink: 0 }}>
          <Icon name="volume" color={color.tertiary} size={VOLUME_ICON} />
          <VolumeScrub value={snap.volume} onSeek={(ratio) => player.setVolume(ratio)} />
          <IconButton
            square
            name="shuffle"
            label={shuffle ? "Shuffle on" : "Shuffle off"}
            size="sm"
            tone={shuffle ? "active" : "ghost"}
            onClick={onShuffle}
          />
          <IconButton
            square
            name={repeat === "one" ? "repeatOne" : "repeat"}
            label={repeatLabel(repeat ?? "off")}
            size="sm"
            tone={repeat && repeat !== "off" ? "active" : "ghost"}
            onClick={onRepeat}
          />
          <IconButton
            square
            name={expanded ? "chevronDown" : "chevronUp"}
            label={expanded ? "Hide now playing" : "Show now playing"}
            size="sm"
            disabled={!loaded && !(upcoming?.length ?? 0)}
            onClick={onToggleExpand}
          />
        </HStack>
      </HStack>
    </VStack>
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
  const chrome = useChromeFocus()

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
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "left") onSeek(Math.max(0, value - 0.1))
        if (key === "right") onSeek(Math.min(1, value + 0.1))
        if (key === "home") onSeek(0)
        if (key === "end") onSeek(1)
      }}
      onMouseDown={(event) => applyX(event.x)}
      onMouseMove={(event) => {
        if (event.pressedButton === 0) applyX(event.x)
      }}
      style={{
        width: VOLUME_WIDTH,
        height: measure.iconSm,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1,
        cursor: "default",
        flexShrink: 0,
        ...focusBorder(chrome.ring, "transparent", radius.sm),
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
              backgroundColor: on ? color.accent : color.overlayStrong,
              pointerEvents: "none",
            }}
          />
        )
      })}
    </div>
  )
}
