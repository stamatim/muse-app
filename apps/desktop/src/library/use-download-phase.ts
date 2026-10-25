import { useEffect, useState } from "react"

import { shouldClearFeedback, type ActionPhase } from "../action-state.ts"

export function useDownloadPhase() {
  const [downloadPhase, setDownloadPhase] = useState<ActionPhase>("idle")
  useEffect(() => {
    if (downloadPhase !== "success" && downloadPhase !== "error") return
    const started = Date.now()
    const id = setInterval(() => {
      if (shouldClearFeedback(downloadPhase, Date.now() - started)) setDownloadPhase("idle")
    }, 200)
    return () => clearInterval(id)
  }, [downloadPhase])
  return { downloadPhase, setDownloadPhase }
}
