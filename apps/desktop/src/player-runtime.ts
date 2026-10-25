import { NativePlayer, type JsPlayerSnapshot } from "@muse/player"

export const player = new NativePlayer()

/** Sync load+play. Blocks the UI thread for up to 30s. Prefer `playPathAsync`. */
export const playPath = (path: string) => {
  player.load(path)
  player.play()
}

/** Load on the libuv pool, then start playback. */
export const playPathAsync = async (path: string) => {
  await player.loadAsync(path)
  player.play()
}

/** Load and play. False when the engine rejects the file. */
export const tryPlayPath = (path: string): boolean => {
  try {
    playPath(path)
    return true
  } catch {
    return false
  }
}

export const tryPlayPathAsync = async (path: string): Promise<boolean> => {
  try {
    await playPathAsync(path)
    return true
  } catch {
    return false
  }
}

export const loadTrack = (path: string) => player.load(path)

export const loadTrackAsync = (path: string) => player.loadAsync(path)

export const requestFilePeaks = (path: string) => {
  player.requestFilePeaks(path)
}

export const cancelFilePeaks = () => {
  player.cancelFilePeaks()
}

export const togglePlayback = (path?: string | null) => {
  const snap = player.snapshot()
  if (path && snap.path !== path) {
    playPath(path)
    return
  }
  if (!snap.path) return
  if (snap.playing) player.pause()
  else player.play()
}

export const retargetPlayback = (from: string, to: string) => {
  const snap = player.snapshot()
  if (snap.path !== from) return
  const wasPlaying = snap.playing
  player.load(to)
  if (wasPlaying) player.play()
}

export const stopIfPlaying = (path: string) => {
  if (player.snapshot().path === path) player.stop()
}

/** Transport snapshot. Request `visualizer` only when the spectrum is visible. */
export const takeSnapshot = (opts?: { visualizer?: boolean }): JsPlayerSnapshot =>
  player.snapshot(Boolean(opts?.visualizer))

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
