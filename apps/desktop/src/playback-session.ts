import { advanceQueue, dropQueuePath, type PlayQueue, type QueueStep } from "./play-queue.ts"

export type PlayResult = "played" | "failed" | "stale"

export type PlaySession = {
  readonly id: number
}

export type PlaybackEngine = {
  loadAsync: (path: string) => Promise<unknown>
  play: () => void
  pause: () => void
  stop: () => void
  seek: (seconds: number) => void
  snapshot: () => { path?: string; playing: boolean }
}

/** Generation-gated loads. Only the latest request may play or rewrite now-playing. */
export const createPlayback = (engine: PlaybackEngine) => {
  let generation = 0
  let pending: string | null = null

  const startSession = (): PlaySession => ({ id: ++generation })
  const isCurrent = (session: PlaySession): boolean => session.id === generation
  const pendingPath = (): string | null => pending
  const isLoading = (): boolean => pending != null

  const finish = (session: PlaySession, path: string) => {
    if (isCurrent(session) && pending === path) pending = null
  }

  const playPathAsync = async (path: string, session = startSession()): Promise<PlayResult> => {
    if (!isCurrent(session)) return "stale"
    pending = path
    try {
      await engine.loadAsync(path)
      if (!isCurrent(session)) return "stale"
      try {
        engine.play()
      } catch {
        return "failed"
      }
      return "played"
    } catch {
      if (!isCurrent(session)) return "stale"
      return "failed"
    } finally {
      finish(session, path)
    }
  }

  const tryPlayPathAsync = async (path: string, session?: PlaySession): Promise<boolean> =>
    (await playPathAsync(path, session)) === "played"

  const applyStep = async (
    step: QueueStep,
    isPlayable: (path: string) => boolean,
    setQueue: (queue: PlayQueue) => void,
    session = startSession(),
  ): Promise<void> => {
    try {
      let current = step
      if (current.play) setQueue(current.queue)
      for (let i = 0; i < 24; i += 1) {
        if (!isCurrent(session)) return
        if (!current.play) {
          setQueue(current.queue)
          return
        }
        const result = await playPathAsync(current.play, session)
        if (result === "stale" || !isCurrent(session)) return
        if (result === "played") {
          setQueue(current.queue)
          return
        }
        const failed = current.play
        current = advanceQueue(
          dropQueuePath(current.queue, failed),
          (path) => path !== failed && isPlayable(path),
        )
        if (current.play) setQueue(current.queue)
      }
      if (isCurrent(session)) setQueue(current.queue)
    } catch {
      // Failed or superseded loads must not become unhandled rejections.
    }
  }

  const togglePlayback = (path?: string | null) => {
    const snap = engine.snapshot()
    const current = pending ?? snap.path
    if (path && current !== path) {
      void playPathAsync(path)
      return
    }
    if (pending) return
    if (!snap.path) return
    try {
      if (snap.playing) engine.pause()
      else engine.play()
    } catch {
      // Nothing loaded yet, or the engine rejected play.
    }
  }

  const retargetPlayback = (from: string, to: string) => {
    const snap = engine.snapshot()
    if ((pending ?? snap.path) !== from) return
    const wasPlaying = snap.playing
    const session = startSession()
    pending = to
    void (async () => {
      try {
        await engine.loadAsync(to)
        if (!isCurrent(session)) return
        if (wasPlaying) engine.play()
      } catch {
        // File vanished or would not open; leave transport as the engine left it.
      } finally {
        finish(session, to)
      }
    })()
  }

  const stopIfPlaying = (path: string) => {
    if ((pending ?? engine.snapshot().path) !== path) return
    generation += 1
    pending = null
    engine.stop()
  }

  const seekIfLoaded = (seconds: number): boolean => {
    if (pending) return false
    if (!engine.snapshot().path) return false
    try {
      engine.seek(seconds)
      return true
    } catch {
      return false
    }
  }

  return {
    startSession,
    isCurrent,
    pendingPath,
    isLoading,
    playPathAsync,
    tryPlayPathAsync,
    applyStep,
    togglePlayback,
    retargetPlayback,
    stopIfPlaying,
    seekIfLoaded,
  }
}
