import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef, useState } from "react"
import type { InboxTrack } from "@muse/contract"

import { audioAtom } from "./client.ts"
import { clock, seekTo } from "./preview-time.ts"
import { Button, Kbd } from "./ui.tsx"
import { trackName } from "./words.ts"

/** How far ← and → move the preview. */
const STEP_SECONDS = 5

type Wanted = { readonly path: string; readonly revision: string; readonly name: string }

/**
 * The quick preview (#71): one track at a time, through the webview's own audio. Space plays and pauses the
 * selected track, or switches to it.
 */
export const usePreview = (say: (text: string) => void) => {
  const [wanted, setWanted] = useState<Wanted | null>(null)
  const audio = useRef<HTMLAudioElement>(null)

  const playPause = () => {
    const element = audio.current
    if (!element) return
    if (element.paused) void element.play().catch(() => {})
    else element.pause()
  }

  const toggle = (track: InboxTrack | null) => {
    if (!track) return
    if (track.state === "unplayable") return say("Muse can’t decode this file, so there is nothing to play.")
    if (track.state === "reading") return say("Muse is still reading this file. Try again in a moment.")
    const isSame = wanted?.path === track.path && wanted.revision === track.revision
    // Still loading: a second press changes its mind.
    if (isSame && !audio.current) setWanted(null)
    else if (isSame) playPause()
    else setWanted({ path: track.path, revision: track.revision, name: trackName(track) })
  }

  return {
    wanted,
    audio,
    toggle,
    playPause,
    /** Whether a track is loaded or loading. */
    isOpen: wanted !== null,
    seek: (by: number) => {
      const element = audio.current
      if (element) element.currentTime = seekTo(element.currentTime, by * STEP_SECONDS, element.duration)
    },
    stop: () => setWanted(null),
    /** The webview can't play it, though Muse could decode it. */
    failed: () => {
      say("This file won’t play in the preview. It can still be processed.")
      setWanted(null)
    },
  }
}

export type PreviewState = ReturnType<typeof usePreview>

/** The player above the shortcuts, while a track is previewed. */
export const PreviewBar = ({ preview }: { preview: PreviewState }) =>
  preview.wanted && (
    <Player key={`${preview.wanted.path} ${preview.wanted.revision}`} preview={preview} wanted={preview.wanted} />
  )

const Player = ({ preview, wanted }: { preview: PreviewState; wanted: Wanted }) => {
  const { audio } = preview
  const loaded = useAtomValue(audioAtom({ path: wanted.path, revision: wanted.revision }))
  const url = AsyncResult.isSuccess(loaded) ? loaded.value : null
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(Number.NaN)
  const [isPlaying, setIsPlaying] = useState(false)

  const isFailed = AsyncResult.isFailure(loaded)
  useEffect(() => {
    if (isFailed) preview.failed()
  }, [isFailed])

  const label = `${clock(time)} of ${clock(length)}`
  return (
    <div
      role="region"
      aria-label="Preview"
      className="flex shrink-0 items-center gap-3 border-t border-border-default px-8 py-2 text-body-sm"
    >
      <Button
        size="sm"
        variant="ghost"
        disabled={!url}
        onClick={preview.playPause}
        // Space stays with the track list.
        onMouseDown={(event) => event.preventDefault()}
        aria-label={isPlaying ? `Pause ${wanted.name}` : `Play ${wanted.name}`}
      >
        <span className="w-10 text-left">{url ? (isPlaying ? "Pause" : "Play") : "Loading"}</span>
        <Kbd>Space</Kbd>
      </Button>
      <span className="w-48 shrink truncate" title={wanted.name}>
        {wanted.name}
      </span>
      <span aria-hidden className="font-mono text-caption text-fg-secondary tabular-nums">
        {clock(time)}
      </span>
      <input
        type="range"
        aria-label="Position"
        aria-valuetext={label}
        min={0}
        max={Number.isFinite(length) ? length : 0}
        step={0.1}
        value={time}
        disabled={!url || !Number.isFinite(length)}
        // The list's keys don't reach a focused slider, so it answers the player's own.
        onKeyDown={(event) => {
          if (event.key === " ") {
            event.preventDefault()
            if (!event.repeat) preview.playPause()
          } else if (event.key === "Escape") {
            event.preventDefault()
            preview.stop()
          }
        }}
        onChange={(event) => {
          const element = audio.current
          if (!element) return
          element.currentTime = Number(event.target.value)
          setTime(element.currentTime)
        }}
        className="min-w-24 flex-1 accent-(--brand-solid)"
      />
      <span aria-hidden className="font-mono text-caption text-fg-secondary tabular-nums">
        {clock(length)}
      </span>
      <Button size="sm" variant="ghost" onClick={preview.stop} aria-label="Stop the preview">
        Stop <Kbd>esc</Kbd>
      </Button>
      {url && (
        <audio
          ref={audio}
          src={url}
          autoPlay
          preload="auto"
          onLoadedMetadata={(event) => setLength(event.currentTarget.duration)}
          onDurationChange={(event) => setLength(event.currentTarget.duration)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={preview.failed}
        />
      )}
    </div>
  )
}
