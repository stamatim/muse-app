import { useEffect, useRef, useState } from "react"
import { pendingNearMisses, type AppSettings, type NearMissRecord, type SchemaField } from "@muse/domain"

import { inboxRefreshFail } from "../empty-copy.ts"
import { formatProgress, inboxRefreshNote, INBOX_REFRESH_MS, nextStatusAfterRefresh } from "../job-status.ts"
import { MuseSession, openSession, saveAppSettings } from "../runtime.ts"
import type { View } from "./types.ts"

export function useLibrarySession(args: {
  runningJob: string | null
  tick: number
  progressRef: { current: { done: number; total: number } }
  setStatus: (value: string | ((current: string) => string)) => void
  setTick: (value: number | ((current: number) => number)) => void
  act: (label: string, run: (signal: AbortSignal) => Promise<string | void>) => Promise<void>
}) {
  const [settings, setSettings] = useState<AppSettings>({})
  const [session, setSession] = useState<MuseSession | null>(null)
  const [view, setView] = useState<View>("inbox")
  const [schema, setSchema] = useState<SchemaField[]>([])
  const [newFieldKey, setNewFieldKey] = useState("")
  const [newFieldLabel, setNewFieldLabel] = useState("")
  const [reviews, setReviews] = useState<NearMissRecord[]>([])
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const { runningJob, tick, progressRef, setStatus, setTick, act } = args

  const persistSettings = async (next: AppSettings) => {
    setSettings(next)
    await saveAppSettings(next)
  }

  const openVault = async (path: string, base: AppSettings = settings) => {
    await act("Opening vault", async (signal) => {
      const next = { ...base, vaultPath: path }
      await persistSettings(next)
      const opened = await openSession(next)
      setSession(opened)
      setSchema((await opened.schema()).fields)
      setView("inbox")
      await opened.sync((progress) => {
        progressRef.current = progress
        setStatus(formatProgress("Opening vault", progress))
      }, signal)
      return `Vault · ${opened.settings.vaultPath}`
    })
  }

  useEffect(() => {
    if (!session) {
      setReviews([])
      return
    }
    void session.nearMisses().then((items) => setReviews(pendingNearMisses(items)))
  }, [session, tick])

  useEffect(() => {
    if (!session) return
    let cancelled = false
    const id = setInterval(() => {
      if (cancelled || runningJob) return
      void session
        .refreshInbox()
        .then((report) => {
          if (cancelled) return
          const note = inboxRefreshNote(report)
          if (!note) return
          setTick((value) => value + 1)
          setStatus((current) => nextStatusAfterRefresh(current, note))
        })
        .catch(() => {
          if (cancelled) return
          setStatus((current) => (current === inboxRefreshFail() ? current : inboxRefreshFail()))
        })
    }, INBOX_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [session, runningJob, setTick, setStatus])

  const counts = {
    inbox: session?.count("inbox") ?? 0,
    collection: session?.count("collection") ?? 0,
    dj: session?.count("dj") ?? 0,
    cold: session?.count("cold") ?? 0,
  }

  return {
    settings,
    setSettings,
    settingsRef,
    session,
    setSession,
    view,
    setView,
    schema,
    setSchema,
    newFieldKey,
    setNewFieldKey,
    newFieldLabel,
    setNewFieldLabel,
    reviews,
    persistSettings,
    openVault,
    counts,
  }
}
