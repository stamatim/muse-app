import { motion as Motion, useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { a11y, isActivateKey, nowPlayingAnnounce, volumeValueText } from "./a11y.ts"
import { setChromeFocused } from "./chrome-focus.ts"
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
import { GAP, stackStyle } from "./layout.ts"
import { overlayEnter, prefersReducedMotion } from "./press-paint.ts"
import { color, measure, radius, stroke } from "./theme.ts"
import { HStack, VStack } from "./components/ui/stack.tsx"

const VOL_STEPS = 10
const VOLUME_WIDTH = 72
const VOLUME_ICON = 16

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
}: {
  tracks: TrackRecord[]
  coverSrc?: string | null
  coverLoading?: boolean
  expanded?: boolean
  upcoming?: string[]
  shuffle?: boolean
  repeat?: RepeatMode
  onToggleExpand?: () => void
  onReveal?: () => void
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
  const artist = track ? trackArtistLine(track) || "Unknown artist" : snap.path ? "Unknown artist" : "Nothing playing"
  const duration = snap.durationSecs || track?.durationSecs || 0
  const loaded = Boolean(snap.path)
  const progress = duration > 0 ? Math.min(1, snap.positionSecs / duration) : 0
  const silent = snap.outputHost === "silent"
  const spectrum = snap.visualizer.spectrum
  const filePeaks = peaksForPath(snap.path, snap.filePeaksPath, snap.filePeaks)
  const expandEnter = overlayEnter(prefersReducedMotion())

  return (
    <VStack
      gap="sm"
      style={{
        flexShrink: 0,
        paddingLeft: GAP.lg,
        paddingRight: GAP.lg,
        paddingTop: measure.playerWrap,
        paddingBottom: measure.playerWrap,
        backgroundColor: color.background,
      }}
    >
      {expanded && (loaded || (upcoming?.length ?? 0) > 0) ? (
        <Motion.div
          initial={expandEnter.initial}
          animate={expandEnter.animate}
          transition={expandEnter.transition}
          style={{ width: "100%" }}
        >
        <div
          testId="now-playing"
          style={{
            minHeight: measure.nowPlaying,
            paddingTop: GAP.lg,
            paddingBottom: GAP.lg,
            paddingLeft: GAP.lg,
            paddingRight: GAP.lg,
            borderRadius: radius.lg,
            backgroundColor: color.card,
            borderWidth: stroke.hairline,
            borderColor: color.borderSubtle,
            ...stackStyle({ direction: "column", gap: "lg" }),
          }}
        >
          <HStack gap="lg">
            <CoverArt src={coverSrc} loading={coverLoading} size={measure.cover} radius={radius.md} />
            <VStack gap="sm" grow>
              <Txt size="title" weight="semibold" truncate>
                {title}
              </Txt>
              <Txt tone="muted" size="caption" truncate>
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
        role="toolbar"
        aria-label="Playback"
        style={{
          height: measure.player,
          minHeight: measure.player,
          maxHeight: measure.player,
          paddingLeft: GAP.lg,
          paddingRight: GAP.lg,
          borderRadius: radius.full,
          backgroundColor: color.card,
          borderWidth: stroke.hairline,
          borderColor: color.border,
        }}
      >
        <div
          style={{
            width: measure.playerCover + GAP.md + measure.playerTitle,
            flexShrink: 0,
            ...stackStyle({ direction: "row", gap: "md", align: "center" }),
            minWidth: 0,
          }}
        >
          <PlayerCoverButton
            loaded={loaded}
            expanded={Boolean(expanded)}
            coverSrc={coverSrc}
            coverLoading={coverLoading}
            onToggle={onToggleExpand}
          />
          <div
            {...a11y({
              role: "status",
              "aria-label": nowPlayingAnnounce(title, artist, snap.playing, loaded),
            })}
            testId="now-playing-status"
            style={{ width: measure.playerTitle, flexShrink: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}
          >
            <Txt size="body" weight="medium" truncate>
              {title}
            </Txt>
            <Txt tone="muted" size="micro" truncate>
              {artist}
              {silent ? " · silent output" : ""}
            </Txt>
          </div>
        </div>

        <BarVisualizer
          spectrum={spectrum}
          playing={snap.playing}
          loaded={loaded}
          nowMs={nowMs}
          width={measure.visMini}
          height={measure.visMiniH}
        />

        <HStack gap="sm" style={{ flexShrink: 0 }}>
          <IconButton
            name="skipBack"
            label="Previous"
            disabled={!loaded && !(upcoming?.length ?? 0)}
            onClick={onPrev}
          />
          <IconButton
            name={snap.playing ? "pause" : "play"}
            label={snap.playing ? "Pause" : "Play"}
            size="lg"
            tone="primary"
            disabled={!loaded}
            onClick={() => togglePlayback()}
          />
          <IconButton
            name="skipForward"
            label="Next"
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
          <Icon name="volume" color={color.mutedForeground} size={VOLUME_ICON} />
          <VolumeScrub value={snap.volume} onSeek={(ratio) => player.setVolume(ratio)} />
          <IconButton
            name="shuffle"
            label={shuffle ? "Shuffle on" : "Shuffle off"}
            size="sm"
            tone={shuffle ? "active" : "ghost"}
            selected={Boolean(shuffle)}
            onClick={onShuffle}
          />
          <IconButton
            name={repeat === "one" ? "repeatOne" : "repeat"}
            label={repeatLabel(repeat ?? "off")}
            size="sm"
            tone={repeat && repeat !== "off" ? "active" : "ghost"}
            selected={Boolean(repeat && repeat !== "off")}
            onClick={onRepeat}
          />
          <IconButton
            name={expanded ? "chevronDown" : "chevronUp"}
            label={expanded ? "Hide now playing" : "Show now playing"}
            size="sm"
            disabled={!loaded && !(upcoming?.length ?? 0)}
            expanded={Boolean(expanded)}
            onClick={onToggleExpand}
          />
        </HStack>
      </HStack>
    </VStack>
  )
}

function PlayerCoverButton({
  loaded,
  expanded,
  coverSrc,
  coverLoading,
  onToggle,
}: {
  loaded: boolean
  expanded: boolean
  coverSrc?: string | null
  coverLoading?: boolean
  onToggle?: () => void
}) {
  const [focused, setFocused] = useState(false)
  const label = expanded ? "Hide now playing" : "Show now playing"
  return (
    <div
      testId="player-cover"
      {...a11y({ role: "button", "aria-label": label, "aria-expanded": expanded })}
      tabIndex={loaded ? 0 : undefined}
      onFocus={() => {
        if (!loaded) return
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        if (!loaded) return
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onToggle?.()
      }}
      onClick={loaded ? onToggle : undefined}
      style={{
        cursor: "default",
        borderRadius: radius.full,
        ...focusBorder(focused),
      }}
    >
      <CoverArt src={coverSrc} loading={coverLoading} size={measure.playerCover} radius={radius.full} />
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
    const bounds = paintedTrackBounds(renderer, trackRef.current?.id)
    if (!bounds) return
    onSeek(ratioFromPointer(x, bounds))
  }

  return (
    <div
      {...a11y({ role: "slider", "aria-label": "Volume", "aria-valuetext": volumeValueText(value) })}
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
              backgroundColor: on ? color.primary : color.secondary,
              pointerEvents: "none",
            }}
          />
        )
      })}
    </div>
  )
}
