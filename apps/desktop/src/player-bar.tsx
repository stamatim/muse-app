import { motion as Motion, useGpuix, type PublicInstance } from "@gpuix/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { trackArtistLine, trackTitle, type TrackRecord } from "@muse/domain"

import { a11y, isActivateKey, nowPlayingAnnounce, volumeValueText } from "./a11y.ts"
import { useChromeFocus } from "./chrome-focus.ts"
import { BarVisualizer } from "./components/ui/bar-visualizer.tsx"
import { Button } from "./components/ui/button.tsx"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { FileWaveform } from "./components/ui/file-waveform.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { QueuePanel } from "./components/ui/queue-panel.tsx"
import { SeekBar } from "./components/ui/seek-bar.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { inspectorShortcutLabel } from "./empty-copy.ts"
import { peaksForPath } from "./file-peaks.ts"
import { focusBorder } from "./focus-style.ts"
import { capturePointer, expandHit, hitBox, passthrough } from "./hit.ts"
import { GAP, stackStyle } from "./layout.ts"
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
  playButtonPaint,
  playButtonState,
} from "./player-chrome.ts"
import { repeatLabel, trackEnded, type RepeatMode } from "./play-queue.ts"
import { player, requestFilePeaks, cancelFilePeaks, takeSnapshot, togglePlayback, type PlayerSnapshot } from "./player-runtime.ts"
import { trackAt, tracksByPath } from "./track-index.ts"
import { innerSize, overlayEnter, prefersReducedMotion, pressInset, pressOpacity, pressTransition } from "./press-paint.ts"
import { paintedTrackBounds, ratioFromPointer } from "./scrubber.ts"
import { color, fill, measure, motion, radius, space, stroke, type } from "./theme.ts"
import { usePress } from "./use-press.ts"
import { HStack, VStack } from "./components/ui/stack.tsx"

const VOL_STEPS = 10

const discretePlayerChanged = (prev: PlayerSnapshot, next: PlayerSnapshot): boolean =>
  prev.path !== next.path ||
  prev.pendingPath !== next.pendingPath ||
  prev.loading !== next.loading ||
  prev.playing !== next.playing ||
  prev.ended !== next.ended ||
  prev.durationSecs !== next.durationSecs ||
  prev.volume !== next.volume ||
  prev.speed !== next.speed ||
  prev.outputHost !== next.outputHost ||
  prev.filePeaksPath !== next.filePeaksPath ||
  prev.error !== next.error ||
  (prev.filePeaks?.length ?? 0) !== (next.filePeaks?.length ?? 0)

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
  muted,
  onMute,
  onVolumeChange,
  onStart,
  cardMaxHeight,
}: {
  /** Play with nothing loaded: start the selected track or the queue. Absent = nothing to start. */
  onStart?: () => void
  /** Tallest the floating now-playing card may be; it scrolls inside past this. */
  cardMaxHeight?: number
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
  muted?: boolean
  onMute?: () => void
  onVolumeChange?: (volume: number) => void
}) {
  const [snap, setSnap] = useState<PlayerSnapshot>(() => takeSnapshot())
  const onPlayingPathRef = useRef(onPlayingPath)
  const onTrackEndedRef = useRef(onTrackEnded)
  const prevSnap = useRef(snap)
  onPlayingPathRef.current = onPlayingPath
  onTrackEndedRef.current = onTrackEnded

  const onClock = useCallback((next: PlayerSnapshot) => {
    if (trackEnded(prevSnap.current, next) && next.path) onTrackEndedRef.current?.(next.path)
    const peaksPath = next.pendingPath ?? next.path
    if (peaksPath) requestFilePeaks(peaksPath)
    else if (prevSnap.current.path || prevSnap.current.pendingPath) cancelFilePeaks()
    if (discretePlayerChanged(prevSnap.current, next)) setSnap(next)
    prevSnap.current = next
    onPlayingPathRef.current?.(next.pendingPath ?? next.path ?? null, next.playing)
  }, [])

  const byPath = useMemo(() => tracksByPath(tracks), [tracks])
  const displayPath = snap.pendingPath ?? snap.path
  const track = trackAt(byPath, displayPath)
  const title = track ? trackTitle(track) : displayPath?.split("/").at(-1) || "Nothing playing"
  const artist = track ? trackArtistLine(track) || "Unknown artist" : displayPath ? "Unknown artist" : "Nothing playing"
  const duration = snap.durationSecs || track?.durationSecs || 0
  const loaded = Boolean(displayPath)
  const silent = snap.outputHost === "silent"
  const filePeaks = peaksForPath(displayPath, snap.filePeaksPath, snap.filePeaks)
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
        position: "relative",
        backgroundColor: color.background,
      }}
    >
      {expanded && hasQueue ? (
        <Motion.div
          initial={expandEnter.initial}
          animate={expandEnter.animate}
          transition={expandEnter.transition}
          // Floats over the list above the docked toolbar instead of taking layout height, so
          // opening it never squeezes the track list out of the window.
          style={{ position: "absolute", left: GAP.lg, right: GAP.lg, bottom: PLAYER_HEIGHT + PLAYER_WRAP * 2 }}
        >
          <div
            testId="now-playing"
            style={{
              minHeight: measure.nowPlaying,
              maxHeight: cardMaxHeight != null ? Math.max(measure.nowPlaying, cardMaxHeight - PLAYER_WRAP) : undefined,
              paddingTop: GAP.lg,
              paddingBottom: GAP.lg,
              paddingLeft: GAP.lg,
              paddingRight: GAP.lg,
              borderRadius: radius.lg,
              backgroundColor: color.card,
              borderWidth: stroke.hairline,
              borderColor: color.borderSubtle,
              ...stackStyle({ direction: "column", gap: "lg" }),
              ...capturePointer,
            }}
          >
            <HStack gap="lg" style={{ flexShrink: 0 }}>
              <CoverArt src={coverSrc} loading={coverLoading} size={measure.cover} radius={radius.md} />
              <VStack gap="sm" grow>
                <Txt size="title" weight="semibold" truncate>
                  {title}
                </Txt>
                <Txt tone="muted" size="caption" truncate>
                  {artist}
                  {silent ? " · silent output" : ""}
                </Txt>
                <LiveNowPlayingMotion
                  playing={snap.playing}
                  loaded={loaded}
                  buffering={snap.loading}
                  duration={duration}
                  peaks={filePeaks}
                />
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
              lookup={(path) => trackAt(byPath, path)}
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
            style={{ width: PLAYER_TITLE, flexShrink: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: stroke.hairline }}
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
          <HStack
            gap="sm"
            justify="center"
            style={{
              flexShrink: 0,
              height: PLAYER_PLAY,
              minHeight: PLAYER_PLAY,
              maxHeight: PLAYER_PLAY,
              alignItems: "center",
            }}
          >
            <IconButton
              name="shuffle"
              label={shuffle ? "Shuffle on" : "Shuffle off"}
              size="sm"
              tone={shuffle ? "active" : "ghost"}
              selected={Boolean(shuffle)}
              onClick={onShuffle}
            />
            <IconButton name="skipBack" label="Previous" size="sm" disabled={!hasQueue} onClick={onPrev} />
            <PlayButton
              playing={snap.playing}
              loaded={loaded}
              canStart={Boolean(onStart)}
              onClick={() => (loaded ? togglePlayback() : onStart?.())}
            />
            <IconButton name="skipForward" label="Next" size="sm" disabled={!hasQueue} onClick={onNext} />
            <IconButton
              name={repeat === "one" ? "repeatOne" : "repeat"}
              label={repeatLabel(repeat ?? "off")}
              size="sm"
              tone={repeat && repeat !== "off" ? "active" : "ghost"}
              selected={Boolean(repeat && repeat !== "off")}
              onClick={onRepeat}
            />
          </HStack>
          <PlayerSeek
            duration={duration}
            disabled={!snap.path || duration <= 0 || snap.loading}
            peaks={filePeaks}
            visualizer={Boolean(expanded)}
            onScrubDrag={onScrubDrag}
            onClock={onClock}
          />
        </VStack>

        <HStack gap="sm" justify="end" style={{ width: PLAYER_SIDE_RIGHT, flexShrink: 0 }}>
          <VolumeMute muted={Boolean(muted)} onMute={onMute} />
          <VolumeScrub
            value={muted ? 0 : snap.volume}
            onSeek={(ratio) => {
              player.setVolume(ratio)
              onVolumeChange?.(ratio)
            }}
            onScrubDrag={onScrubDrag}
          />
          <SpeedChip
            speed={tempo}
            onChange={(next) => {
              player.setSpeed(next)
              onSpeedChange?.(next)
            }}
          />
          <IconButton
            name={expanded ? "chevronDown" : "chevronUp"}
            label={expanded ? "Hide queue" : "Show queue"}
            size="sm"
            tone={expanded ? "active" : "ghost"}
            disabled={!hasQueue}
            expanded={Boolean(expanded)}
            onClick={onToggleExpand}
          />
          <IconButton
            name="panel"
            label={inspectorShortcutLabel(Boolean(inspectorOpen))}
            size="sm"
            tone={inspectorOpen ? "active" : "ghost"}
            expanded={Boolean(inspectorOpen)}
            selected={Boolean(inspectorOpen)}
            onClick={onToggleInspector}
          />
        </HStack>
      </HStack>
    </VStack>
  )
}

function PlayButton({
  playing,
  loaded,
  canStart,
  onClick,
}: {
  playing: boolean
  loaded: boolean
  canStart: boolean
  onClick?: () => void
}) {
  const look = playButtonPaint(playButtonState(loaded, playing, canStart))
  const disabled = look.disabled
  const chrome = useChromeFocus()
  const press = usePress(disabled)
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, disabled, reduced)
  const painted = innerSize(PLAYER_PLAY, inset)
  const fillColor = look.fill === "primary" ? color.primary : "transparent"
  const iconColor = look.fill === "primary" ? color.primaryForeground : color.mutedForeground
  return (
    <div
      style={{
        width: PLAYER_PLAY,
        height: PLAYER_PLAY,
        minWidth: PLAYER_PLAY,
        minHeight: PLAYER_PLAY,
        maxHeight: PLAYER_PLAY,
        flexShrink: 0,
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        {...a11y({ role: "button", "aria-label": look.label })}
        testId={look.label}
        tabIndex={disabled ? undefined : 0}
        onFocus={chrome.onFocus}
        onBlur={chrome.onBlur}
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
          ...capturePointer,
          position: "absolute",
          left: 0,
          top: 0,
          width: PLAYER_PLAY,
          height: PLAYER_PLAY,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "default",
          borderRadius: radius.full,
          opacity: disabled ? motion.disabledOpacity : 1,
          ...focusBorder(chrome.ring, "transparent", radius.full),
          hover: disabled ? undefined : { backgroundColor: look.fill === "primary" ? color.primary : color.accent },
        }}
      >
        <Motion.div
          initial={false}
          animate={{
            width: painted,
            height: painted,
            opacity: pressOpacity(press.pressed, disabled),
          }}
          transition={pressTransition(reduced)}
          style={{
            ...passthrough,
            width: painted,
            height: painted,
            borderRadius: radius.full,
            backgroundColor: fillColor,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={look.icon} color={iconColor} size={space[4]} />
        </Motion.div>
      </div>
    </div>
  )
}

function PlayerSeek({
  duration,
  disabled,
  peaks,
  visualizer,
  onScrubDrag,
  onClock,
}: {
  duration: number
  disabled: boolean
  peaks?: number[] | null
  visualizer?: boolean
  onScrubDrag?: (handler: ((x: number) => void) | null, finish: (() => void) | null) => void
  onClock: (snap: PlayerSnapshot) => void
}) {
  const [positionSecs, setPositionSecs] = useState(() => takeSnapshot().positionSecs)
  const onClockRef = useRef(onClock)
  const visualizerRef = useRef(Boolean(visualizer))
  onClockRef.current = onClock
  visualizerRef.current = Boolean(visualizer)

  useEffect(() => {
    const id = setInterval(() => {
      const next = takeSnapshot({ visualizer: visualizerRef.current })
      setPositionSecs(next.positionSecs)
      onClockRef.current(next)
    }, 33)
    return () => clearInterval(id)
  }, [])

  const progress = duration > 0 ? Math.min(1, positionSecs / duration) : 0
  return (
    <SeekBar
      progress={progress}
      duration={duration}
      positionSecs={positionSecs}
      disabled={disabled}
      peaks={peaks}
      onSeek={(ratio) => {
        if (duration <= 0) return
        try {
          player.seek(ratio * duration)
        } catch {
          // Nothing loaded, or the engine rejected the seek.
        }
      }}
      onScrubDrag={onScrubDrag}
    />
  )
}

function LiveNowPlayingMotion({
  playing,
  loaded,
  buffering,
  duration,
  peaks,
}: {
  playing: boolean
  loaded: boolean
  buffering?: boolean
  duration: number
  peaks?: number[] | null
}) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [spectrum, setSpectrum] = useState(() => takeSnapshot({ visualizer: true }).visualizer.spectrum)
  const [progress, setProgress] = useState(() => {
    const snap = takeSnapshot()
    const total = snap.durationSecs || duration
    return total > 0 ? Math.min(1, snap.positionSecs / total) : 0
  })

  useEffect(() => {
    const id = setInterval(() => {
      const next = takeSnapshot({ visualizer: true })
      const total = next.durationSecs || duration
      setNowMs(Date.now())
      setSpectrum(next.visualizer.spectrum)
      setProgress(total > 0 ? Math.min(1, next.positionSecs / total) : 0)
    }, 33)
    return () => clearInterval(id)
  }, [duration])

  return (
    <>
      <BarVisualizer
        testId="now-playing-visualizer"
        spectrum={spectrum}
        playing={playing}
        loaded={loaded}
        buffering={buffering}
        nowMs={nowMs}
        width={measure.visualizer}
        height={measure.row}
      />
      {peaks ? (
        <FileWaveform testId="now-playing-waveform" peaks={peaks} progress={progress} height={measure.fileWave} />
      ) : null}
    </>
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
  const chrome = useChromeFocus()
  const label = expanded ? "Hide queue" : "Show queue"
  return (
    <div
      testId="player-cover"
      {...a11y({ role: "button", "aria-label": label, "aria-expanded": expanded })}
      tabIndex={loaded ? 0 : undefined}
      onFocus={() => {
        if (loaded) chrome.onFocus()
      }}
      onBlur={chrome.onBlur}
      onKeyDown={(event) => {
        if (!loaded) return
        if (isActivateKey(event.key ?? event.keyChar ?? "")) onToggle?.()
      }}
      onClick={loaded ? onToggle : undefined}
      style={{
        ...hitBox,
        width: PLAYER_COVER,
        height: PLAYER_COVER,
        flexShrink: 0,
        cursor: "default",
        borderRadius: radius.md,
        backgroundColor: color.secondary,
        ...focusBorder(chrome.ring),
      }}
    >
      <CoverArt src={coverSrc} loading={coverLoading} size={PLAYER_COVER} radius={radius.md} />
    </div>
  )
}

function VolumeMute({ muted, onMute }: { muted: boolean; onMute?: () => void }) {
  const chrome = useChromeFocus()
  const hit = expandHit(PLAYER_CONTROL)
  return (
    <div
      style={{
        width: PLAYER_CONTROL,
        height: PLAYER_CONTROL,
        minWidth: PLAYER_CONTROL,
        minHeight: PLAYER_CONTROL,
        flexShrink: 0,
        position: "relative",
        pointerEvents: "none",
      }}
    >
      <div
        {...a11y({
          role: "button",
          "aria-label": muted ? "Unmute" : "Mute",
          "aria-pressed": muted,
        })}
        testId="volume-mute"
        tabIndex={0}
        onFocus={chrome.onFocus}
        onBlur={chrome.onBlur}
        onKeyDown={(event) => {
          if (isActivateKey(event.key ?? event.keyChar ?? "")) onMute?.()
        }}
        onClick={onMute}
        style={{
          ...capturePointer,
          position: "absolute",
          left: hit.inset,
          top: hit.inset,
          width: hit.hit,
          height: hit.hit,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "default",
          opacity: muted ? motion.disabledOpacity : 1,
          ...focusBorder(chrome.ring, "transparent", radius.md),
          hover: { backgroundColor: color.accent },
        }}
      >
        <Icon name="volume" color={muted ? color.foreground : color.mutedForeground} size={PLAYER_VOLUME_ICON} />
      </div>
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
  const chrome = useChromeFocus()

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
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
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
        ...hitBox,
        width: PLAYER_VOLUME_WIDTH,
        height: PLAYER_CONTROL,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: measure.playhead,
        cursor: "default",
        flexShrink: 0,
        borderRadius: radius.sm,
        ...focusBorder(chrome.ring),
      }}
    >
      {Array.from({ length: VOL_STEPS }, (_, i) => {
        const ratio = (i + 0.5) / VOL_STEPS
        const on = ratio <= value + 1 / (VOL_STEPS * 2)
        return (
          <div
            key={i}
            style={{
              ...passthrough,
              flexGrow: 1,
              height: on ? type.size.bodyLg : space[2],
              borderRadius: stroke.hairline,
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
  const chrome = useChromeFocus()
  const press = usePress()
  const reduced = prefersReducedMotion()
  const inset = pressInset(press.pressed, false, reduced)
  const painted = innerSize(PLAYER_CONTROL, inset)
  const off = speed === DEFAULT_SPEED
  const apply = (next: number) => onChange(clampSpeed(next))
  return (
    <div
      {...a11y({ role: "button", "aria-label": `Playback speed ${formatSpeed(speed)}` })}
      testId="playback-speed"
      tabIndex={0}
      onFocus={chrome.onFocus}
      onBlur={chrome.onBlur}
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
        ...hitBox,
        height: PLAYER_CONTROL,
        minHeight: PLAYER_CONTROL,
        maxHeight: PLAYER_CONTROL,
        minWidth: PLAYER_SPEED_MIN,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        ...focusBorder(chrome.ring),
        backgroundColor: off ? "transparent" : color.secondary,
        hover: { backgroundColor: off ? color.accent : fill.secondaryHover },
      }}
    >
      <Motion.div
        initial={false}
        animate={{ height: painted, opacity: pressOpacity(press.pressed, false) }}
        transition={pressTransition(reduced)}
        style={{
          ...passthrough,
          height: painted,
          paddingLeft: GAP.md,
          paddingRight: GAP.md,
          borderRadius: radius.md,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <text
          style={{
            ...passthrough,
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
