import { NativePlayer, type JsPlayerSnapshot } from "@muse/player"

import { createPlayback } from "./playback-session.ts"

export const player = new NativePlayer()

export const DEFAULT_VOLUME = 1

export const clampVolume = (value: number | null | undefined): number => {
  if (value == null || !Number.isFinite(value)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, value))
}

const playback = createPlayback({
  loadAsync: (path) => player.loadAsync(path),
  play: () => {
    player.play()
  },
  pause: () => player.pause(),
  stop: () => player.stop(),
  seek: (seconds) => player.seek(seconds),
  snapshot: () => player.snapshot(),
})

export const seekIfLoaded = playback.seekIfLoaded

/** Load on the libuv pool, then start playback if this request is still current. */
export const playPathAsync = playback.playPathAsync

export const tryPlayPathAsync = playback.tryPlayPathAsync

export const loadTrackAsync = (path: string) => player.loadAsync(path)

export const applyQueueStep = playback.applyStep

export const pendingPath = playback.pendingPath

export const isLoading = playback.isLoading

export const requestFilePeaks = (path: string) => {
  player.requestFilePeaks(path)
}

export const cancelFilePeaks = () => {
  player.cancelFilePeaks()
}

export const togglePlayback = playback.togglePlayback

export const retargetPlayback = playback.retargetPlayback

export const stopIfPlaying = playback.stopIfPlaying

export type PlayerSnapshot = JsPlayerSnapshot & {
  loading: boolean
  pendingPath?: string
}

/** Transport snapshot. Request `visualizer` only when the spectrum is visible. */
export const takeSnapshot = (opts?: { visualizer?: boolean }): PlayerSnapshot => {
  const snap = player.snapshot(Boolean(opts?.visualizer))
  const pending = playback.pendingPath()
  return {
    ...snap,
    loading: pending != null,
    pendingPath: pending ?? undefined,
  }
}

export const formatTime = (secs: number): string => {
  if (!Number.isFinite(secs) || secs < 0) return "0:00"
  const total = Math.floor(secs)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes)
  const ss = String(seconds).padStart(2, "0")
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export type { JsPlayerSnapshot }
