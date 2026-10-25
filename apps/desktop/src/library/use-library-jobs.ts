import { useRef, useState } from "react"
import { formatCancelled, isJobCancelled } from "@muse/domain"

import { recoverStatus } from "../empty-copy.ts"
import type { pushToast } from "../toast-queue.ts"

export function useLibraryJobs(notify: (input: Parameters<typeof pushToast>[1]) => void) {
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState("Ready")
  const [runningJob, setRunningJob] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const busy = Boolean(runningJob)
  const abortRef = useRef<AbortController | null>(null)
  const progressRef = useRef<{ done: number; total: number }>({ done: 0, total: 0 })

  const act = async (label: string, run: (signal: AbortSignal) => Promise<string | void>) => {
    const controller = new AbortController()
    abortRef.current = controller
    progressRef.current = { done: 0, total: 0 }
    setRunningJob(label)
    setError(null)
    setStatus(label)
    try {
      const result = await run(controller.signal)
      setTick((value) => value + 1)
      setStatus(typeof result === "string" && result.trim() ? result : "Ready")
    } catch (cause) {
      if (isJobCancelled(cause)) {
        const note = formatCancelled(label.replace(/ing$/, ""), progressRef.current.done, progressRef.current.total)
        notify({ kind: "info", title: note })
        setStatus(note)
        setTick((value) => value + 1)
      } else {
        const message = recoverStatus(cause instanceof Error ? cause.message : String(cause))
        setError(message)
        // The status strip is one truncating line; the toast wraps, so the recovery step is always readable.
        notify({ kind: "error", title: `${label} failed`, detail: message })
        setStatus("Ready")
      }
    } finally {
      abortRef.current = null
      setRunningJob(null)
    }
  }

  return {
    error,
    setError,
    status,
    setStatus,
    runningJob,
    busy,
    tick,
    setTick,
    act,
    abortRef,
    progressRef,
  }
}
