import { useEffect, useRef, useState } from "react"

import { expireToasts, pushToast, type Toast } from "../toast-queue.ts"
import type { PendingUndo } from "./types.ts"

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const undos = useRef(new Map<string, PendingUndo>())
  const undoSeq = useRef(0)

  useEffect(() => {
    const id = setInterval(() => setToasts((queue) => expireToasts(queue)), 250)
    return () => clearInterval(id)
  }, [])

  const notify = (input: Parameters<typeof pushToast>[1]) => {
    setToasts((queue) => pushToast(queue, input))
  }

  const stashUndo = (undo: PendingUndo) => {
    undoSeq.current += 1
    const id = `undo-${undoSeq.current}`
    undos.current.set(id, undo)
    return id
  }

  return { toasts, setToasts, notify, undos, stashUndo }
}
