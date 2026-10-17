import { motion as Motion, useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { a11y, isActivateKey, nowPlayingAnnounce, volumeValueText } from "./a11y.ts"
import { setChromeFocused } from "./chrome-focus.ts"
import { BarVisualizer } from "./components/ui/bar-visualizer.tsx"
import { Button } from "./components/ui/button.tsx"
import { FileWaveform } from "./components/ui/file-waveform.tsx"
import { QueuePanel } from "./components/ui/queue-panel.tsx"
import { focusBorder } from "./focus-style.ts"
import { ICONS, type IconName } from "./icons.ts"
import { SeekBar } from "./components/ui/seek-bar.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { peaksForPath } from "./file-peaks.ts"
import { inspectorShortcutLabel } from "./empty-copy.ts"
import { clampSpeed, cycleSpeed, DEFAULT_SPEED, formatSpeed } from "./playback-speed.ts"
import {
  PLAYER_CONTROL,
  PLAYER_COVER,
  PLAYER_HEIGHT,
  PLAYER_PLAY,
  PLAYER_SIDE_LEFT,
  PLAYER_SIDE_RIGHT,
  PLAYER_SPEED_MIN,
  PLAYER_TITLE,
  PLAYER_VOLUME_ICON,
  PLAYER_VOLUME_WIDTH,
  PLAYER_WRAP,
} from "./player-chrome.ts"
import { repeatLabel, trackEnded, type RepeatMode } from "./play-queue.ts"
import { player, requestFilePeaks, cancelFilePeaks, togglePlayback, type JsPlayerSnapshot } from "./player-runtime.ts"
import { innerSize, overlayEnter, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "./press-paint.ts"
import { paintedTrackBounds, ratioFromPointer } from "./scrubber.ts"
import { GAP, stackStyle } from "./layout.ts"
import { color, measure, radius, stroke, type } from "./theme.ts"
import { usePress } from "./use-press.ts"
import { HStack, VStack } from "./components/ui/stack.tsx"

const NONE = { pointerEvents: "none" as const }
const HIT = { position: "relative" as const }
const VOL_STEPS = 10

export function PlayerBar({
  tracks,
  coverSrc,
  coverLoading,
  expanded,
  upcoming,
  shuffle,
  repeat,
  inspectorOpen,
  onToggleExpand,
  onToggleInspector,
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
  speed,
  onSpeedChange,
}: {
  tracks: TrackRecord[]
  coverSrc?: string | null
  coverLoading?: boolean
  expanded?: boolean
  upcoming?: string[]
  shuffle?: boolean
  repeat?: RepeatMode
  inspectorOpen?: boolean
  onToggleExpand?: () => void
  onToggleInspector?: () => void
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
  speed?: number
  onSpeedChange?: (speed: number) => void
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
  const tempo = clampSpeed(speed ?? snap.speed ?? DEFAULT_SPEED)
  const hasQueue = loaded || (upcoming?.length ?? 0) > 0

  useEffect(() => {
    player.setSpeed(tempo)
  }, [tempo])

  return (
    <VStack
      gap="sm"
      style={{
        flexShrink: 0,
        paddingLeft: GAP.lg,
        paddingRight: GAP.lg,
        paddingTop: PLAYER_WRAP,
        paddingBottom: PLAYER_WRAP,
        backgroundColor: color.background,
      }}
    >
      {expanded && hasQueue ? (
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
              <NowPlayingArt src={coverSrc} loading={coverLoading} size={measure.cover} radius={radius.md} />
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
          height: PLAYER_HEIGHT,
          minHeight: PLAYER_HEIGHT,
          maxHeight: PLAYER_HEIGHT,
          paddingLeft: GAP.lg,
          paddingRight: GAP.lg,
          borderRadius: radius.lg,
          backgroundColor: color.card,
          borderWidth: stroke.hairline,
          borderColor: color.borderSubtle,
          alignItems: "center",
        }}
      >
        <HStack gap="sm" style={{ width: PLAYER_SIDE_LEFT, flexShrink: 0, minWidth: 0 }}>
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
            style={{ width: PLAYER_TITLE, flexShrink: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}
          >
            <Txt size="body" weight="medium" truncate>
              {title}
            </Txt>
            <Txt tone="muted" size="micro" truncate>
              {artist}
              {silent ? " · silent output" : ""}
            </Txt>
          </div>
        </HStack>

        <VStack gap="xs" grow style={{ minWidth: 0, justifyContent: "center" }}>
          <HStack gap="sm" justify="center" style={{ flexShrink: 0 }}>
            <TransportButton
              name="shuffle"
              label={shuffle ? "Shuffle on" : "Shuffle off"}
              active={Boolean(shuffle)}
              onClick={onShuffle}
            />
            <TransportButton
              name="skipBack"
              label="Previous"
              disabled={!hasQueue}
              onClick={onPrev}
            />
            <TransportButton
              name={snap.playing ? "pause" : "play"}
              label={snap.playing ? "Pause" : "Play"}
              kind="play"
              primary
              disabled={!loaded}
              onClick={() => togglePlayback()}
            />
            <TransportButton
              name="skipForward"
              label="Next"
              disabled={!hasQueue}
              onClick={onNext}
            />
            <TransportButton
              name={repeat === "one" ? "repeatOne" : "repeat"}
              label={repeatLabel(repeat ?? "off")}
              active={Boolean(repeat && repeat !== "off")}
              onClick={onRepeat}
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
        </VStack>

        <HStack gap="sm" justify="end" style={{ width: PLAYER_SIDE_RIGHT, flexShrink: 0 }}>
          <svg
            source={ICONS.volume}
            style={{ ...NONE, width: PLAYER_VOLUME_ICON, height: PLAYER_VOLUME_ICON, color: color.mutedForeground }}
          />
          <VolumeScrub value={snap.volume} onSeek={(ratio) => player.setVolume(ratio)} onScrubDrag={onScrubDrag} />
          <SpeedChip
            speed={tempo}
            onChange={(next) => {
              player.setSpeed(next)
              onSpeedChange?.(next)
            }}
          />
          <TransportButton
            name={expanded ? "chevronDown" : "chevronUp"}
            label={expanded ? "Hide queue" : "Show queue"}
            active={Boolean(expanded)}
            disabled={!hasQueue}
            expanded={Boolean(expanded)}
            onClick={onToggleExpand}
          />
          <TransportButton
            name="panel"
            label={inspectorShortcutLabel(Boolean(inspectorOpen))}
            active={Boolean(inspectorOpen)}
            expanded={Boolean(inspectorOpen)}
            selected={Boolean(inspectorOpen)}
            onClick={onToggleInspector}
          />
        </HStack>
      </HStack>
    </VStack>
  )
}

function TransportButton({
  name,
  label,
  onClick,
  disabled,
  primary,
  active,
  kind = "control",
  expanded,
  selected,
}: {
  name: IconName
  label: string
  onClick?: () => void
  disabled?: boolean
  primary?: boolean
  active?: boolean
  kind?: "play" | "control"
  expanded?: boolean
  selected?: boolean
}) {
  const [focused, setFocused] = useState(false)
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const size = kind === "play" ? PLAYER_PLAY : PLAYER_CONTROL
  const inset = pressInset(press.pressed, Boolean(disabled), reduced)
  const painted = innerSize(size, inset)
  const fill = primary ? color.primary : active ? color.secondary : "transparent"
  const iconColor = primary ? color.primaryForeground : active ? color.foreground : color.mutedForeground
  return (
    <div
      {...a11y({
        role: "button",
        "aria-label": label,
        "aria-expanded": expanded,
        "aria-selected": selected,
      })}
      testId={label}
      tabIndex={disabled ? undefined : 0}
      onFocus={() => {
        setFocused(true)
        setChromeFocused(true)
      }}
      onBlur={() => {
        setFocused(false)
        setChromeFocused(false)
      }}
      onKeyDown={(event) => {
        if (disabled) return
        press.onKeyDown(event)
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onClick?.()
      }}
      onKeyUp={press.onKeyUp}
      onMouseDown={disabled ? undefined : press.onMouseDown}
      onMouseUp={press.onMouseUp}
      onMouseLeave={press.onMouseLeave}
      onClick={disabled ? undefined : onClick}
      style={{
        ...HIT,
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        opacity: disabled ? 0.5 : 1,
        ...focusBorder(focused),
        hover: disabled ? undefined : { backgroundColor: primary ? color.primary : color.accent },
      }}
    >
      <Motion.div
        initial={false}
        animate={{ width: painted, height: painted, opacity: pressOpacity(press.pressed, Boolean(disabled)) }}
        transition={pressTransition(reduced)}
        style={{
          ...NONE,
          width: painted,
          height: painted,
          borderRadius: kind === "play" ? radius.md : Math.min(radius.md, 10),
          backgroundColor: fill,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg source={ICONS[name]} style={{ ...NONE, width: kind === "play" ? 16 : 14, height: kind === "play" ? 16 : 14, color: iconColor }} />
      </Motion.div>
    </div>
  )
}

function NowPlayingArt({
  src,
  loading,
  size,
  radius: corner,
}: {
  src?: string | null
  loading?: boolean
  size: number
  radius: number
}) {
  if (loading && !src) {
    return (
      <div
        style={{
          ...NONE,
          width: size,
          height: size,
          borderRadius: corner,
          backgroundColor: color.muted,
          flexShrink: 0,
        }}
      />
    )
  }
  if (src) {
    return (
      <img
        src={src}
        alt=""
        objectFit="cover"
        style={{ ...NONE, width: size, height: size, borderRadius: corner, flexShrink: 0 }}
      />
    )
  }
  return (
    <div
      style={{
        ...NONE,
        width: size,
        height: size,
        borderRadius: corner,
        backgroundColor: color.card,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <svg source={ICONS.disc} style={{ ...NONE, width: Math.round(size * 0.38), height: Math.round(size * 0.38), color: color.mutedForeground }} />
    </div>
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
  const label = expanded ? "Hide queue" : "Show queue"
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
        ...HIT,
        width: PLAYER_COVER,
        height: PLAYER_COVER,
        flexShrink: 0,
        cursor: "default",
        borderRadius: radius.md,
        backgroundColor: color.secondary,
        ...focusBorder(focused),
      }}
    >
      <NowPlayingArt src={coverSrc} loading={coverLoading} size={PLAYER_COVER} radius={radius.md} />
    </div>
  )
}

function VolumeScrub({
  value,
  onSeek,
  onScrubDrag,
}: {
  value: number
  onSeek: (ratio: number) => void
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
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

  const finish = () => {
    onScrubDrag?.(null, null)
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
      onMouseDown={(event) => {
        applyX(event.x)
        onScrubDrag?.((x) => applyX(x), finish)
      }}
      onMouseUp={finish}
      style={{
        ...HIT,
        width: PLAYER_VOLUME_WIDTH,
        height: PLAYER_CONTROL,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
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
              ...NONE,
              flexGrow: 1,
              height: on ? 14 : 8,
              borderRadius: 1,
              backgroundColor: on ? color.primary : color.secondary,
            }}
          />
        )
      })}
    </div>
  )
}

function SpeedChip({
  speed,
  onChange,
}: {
  speed: number
  onChange: (speed: number) => void
}) {
  const [focused, setFocused] = useState(false)
  const press = usePress()
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, false, reduced)
  const painted = innerSize(PLAYER_CONTROL, inset)
  const off = speed === DEFAULT_SPEED
  const apply = (next: number) => onChange(clampSpeed(next))
  return (
    <div
      testId="playback-speed"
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
        press.onKeyDown(event)
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        if (key === "enter" || key === "space" || key === " ") apply(cycleSpeed(speed))
        if (key === "left") apply(cycleSpeed(speed, -1))
        if (key === "right") apply(cycleSpeed(speed, 1))
        if (key === "home") apply(DEFAULT_SPEED)
      }}
      onKeyUp={press.onKeyUp}
      onMouseDown={press.onMouseDown}
      onMouseUp={press.onMouseUp}
      onMouseLeave={press.onMouseLeave}
      onClick={(event) => apply(event.modifiers?.shift ? DEFAULT_SPEED : cycleSpeed(speed))}
      style={{
        ...HIT,
        height: PLAYER_CONTROL,
        minHeight: PLAYER_CONTROL,
        maxHeight: PLAYER_CONTROL,
        minWidth: PLAYER_SPEED_MIN,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        ...focusBorder(focused),
        hover: { backgroundColor: color.accent },
      }}
    >
      <Motion.div
        initial={false}
        animate={{ height: painted, opacity: pressOpacity(press.pressed, false) }}
        transition={pressTransition(reduced)}
        style={{
          ...NONE,
          height: painted,
          paddingLeft: GAP.md,
          paddingRight: GAP.md,
          borderRadius: radius.md,
          backgroundColor: off ? "transparent" : color.secondary,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <text
          style={{
            ...NONE,
            color: off ? color.mutedForeground : color.foreground,
            fontSize: type.size.caption,
            fontFamily: type.mono,
            fontWeight: type.weight.medium,
            whiteSpace: "nowrap",
          }}
        >
          {formatSpeed(speed)}
        </text>
      </Motion.div>
    </div>
  )
}
