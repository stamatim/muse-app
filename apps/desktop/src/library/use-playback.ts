import { useEffect, useMemo, useRef, useState } from "react"
import type { AppSettings, TrackRecord } from "@muse/domain"

import {
  emptyQueue,
  playFromList,
  pruneQueue,
  snapshotQueue,
  type PlayQueue,
  type QueueStep,
} from "../play-queue.ts"
import {
  applyQueueStep,
  clampVolume,
  pendingPath,
  player,
  togglePlayback,
} from "../player-runtime.ts"
import { savePlayQueue } from "../runtime.ts"

export function usePlayback(args: {
  settings: AppSettings
  persistSettings: (next: AppSettings) => Promise<void>
  session: { cache: { playablePaths: () => Set<string> } } | null
  tick: number
  tracks: TrackRecord[]
}) {
  const [nowPlaying, setNowPlaying] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [queue, setQueue] = useState<PlayQueue>(() => emptyQueue())
  const queueRef = useRef(queue)
  queueRef.current = queue
  const [queueReady, setQueueReady] = useState(false)
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false)
  const scrubMove = useRef<((x: number) => void) | null>(null)
  const scrubEnd = useRef<(() => void) | null>(null)
  const [scrubbing, setScrubbing] = useState(false)

  useEffect(() => {
    if (!queueReady) return
    void savePlayQueue(snapshotQueue(queue))
  }, [queue, queueReady])

  const playablePaths = useMemo(() => {
    void args.tick
    return args.session?.cache.playablePaths() ?? new Set<string>()
  }, [args.session, args.tick])

  useEffect(() => {
    if (!args.session || !queueReady) return
    setQueue((current) => pruneQueue(current, (path) => playablePaths.has(path)))
  }, [args.session, args.tick, queueReady, playablePaths])

  const applyVolume = (volume: number, muted = false) => {
    const next = clampVolume(volume)
    player.setVolume(muted ? 0 : next)
    void args.persistSettings({ ...args.settings, volume: next, muted })
  }

  const toggleMute = () => applyVolume(clampVolume(args.settings.volume), !args.settings.muted)

  const isPlayable = (path: string) => playablePaths.has(path)

  const playableList = () => args.tracks.filter((track) => track.playable).map((track) => track.path)

  const commitQueue = (next: PlayQueue) => {
    queueRef.current = next
    setQueue(next)
  }

  const applyStep = (step: QueueStep) => {
    void applyQueueStep(step, isPlayable, commitQueue)
  }

  const startFromList = (path: string) => {
    applyStep({ queue: playFromList(queueRef.current, path, playableList()), play: path, ended: false })
  }

  const toggleOrStart = (path?: string | null) => {
    const current = pendingPath() ?? player.snapshot().path
    if (path && current !== path) startFromList(path)
    else togglePlayback(path)
  }

  /** A release outside the window never reaches us; the first move with no button held ends the drag there. */
  const dragScrub = (x: number, pressedButton: number | undefined) => {
    if (!scrubMove.current) return
    if (pressedButton == null) scrubEnd.current?.()
    else scrubMove.current(x)
  }

  return {
    nowPlaying,
    setNowPlaying,
    isPlaying,
    setIsPlaying,
    queue,
    setQueue,
    queueRef,
    queueReady,
    setQueueReady,
    nowPlayingOpen,
    setNowPlayingOpen,
    playablePaths,
    applyVolume,
    toggleMute,
    isPlayable,
    playableList,
    commitQueue,
    applyStep,
    startFromList,
    toggleOrStart,
    scrubMove,
    scrubEnd,
    scrubbing,
    setScrubbing,
    dragScrub,
  }
}
