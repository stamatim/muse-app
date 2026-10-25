import { useEffect } from "react"
import type { AppSettings, SchemaField } from "@muse/domain"

import { recoverStatus } from "../empty-copy.ts"
import { formatProgress } from "../job-status.ts"
import { resolveInspectorWidth, resolveSidebarWidth } from "../pane-resize.ts"
import { restoreQueue, type PlayQueue } from "../play-queue.ts"
import { clampSpeed } from "../playback-speed.ts"
import { clampVolume, player } from "../player-runtime.ts"
import { loadPlayQueue, MuseSession, openSession, readAppSettings, SettingsCorrupt } from "../runtime.ts"

export function useAppBootstrap(args: {
  setSettings: (settings: AppSettings) => void
  setError: (error: string | null) => void
  setInspectorOpen: (open: boolean) => void
  setSidebarWidth: (width: number) => void
  setInspectorWidth: (width: number) => void
  setQueue: (queue: PlayQueue) => void
  setQueueReady: (ready: boolean) => void
  setSession: (session: MuseSession) => void
  setSchema: (fields: SchemaField[]) => void
  setStatus: (status: string) => void
  setTick: (value: number | ((current: number) => number)) => void
  progressRef: { current: { done: number; total: number } }
}) {
  const {
    setSettings,
    setError,
    setInspectorOpen,
    setSidebarWidth,
    setInspectorWidth,
    setQueue,
    setQueueReady,
    setSession,
    setSchema,
    setStatus,
    setTick,
    progressRef,
  } = args

  useEffect(() => {
    void (async () => {
      let loaded
      try {
        const result = await readAppSettings()
        loaded = result.settings
        if (result.warning) setError(result.warning)
      } catch (cause) {
        setError(cause instanceof SettingsCorrupt || cause instanceof Error ? cause.message : String(cause))
        setQueueReady(true)
        return
      }
      setSettings(loaded)
      setInspectorOpen(loaded.inspectorOpen !== false)
      setSidebarWidth(resolveSidebarWidth(loaded.sidebarWidth))
      setInspectorWidth(resolveInspectorWidth(loaded.inspectorWidth))
      setQueue(restoreQueue((await loadPlayQueue()) ?? loaded.queue, () => true))
      player.setSpeed(clampSpeed(loaded.playbackSpeed))
      player.setVolume(loaded.muted ? 0 : clampVolume(loaded.volume))
      setQueueReady(true)
      if (loaded.vaultPath) {
        try {
          const opened = await openSession(loaded)
          setSession(opened)
          setSchema((await opened.schema()).fields)
          setStatus(`Vault · ${opened.settings.vaultPath}`)
          void opened
            .sync((progress) => {
              progressRef.current = progress
              setStatus(formatProgress("Syncing library", progress))
            })
            .then(() => {
              setTick((value) => value + 1)
              setStatus(`Vault · ${opened.settings.vaultPath}`)
            })
            .catch((cause) => {
              setError(recoverStatus(cause instanceof Error ? cause.message : String(cause)))
            })
        } catch (cause) {
          setError(recoverStatus(cause instanceof Error ? cause.message : String(cause)))
        }
      }
    })()
  }, [])
}
