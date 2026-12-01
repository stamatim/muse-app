import { Toast } from "@base-ui/react/toast"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useEffectEvent, useRef } from "react"
import type { HistoryEntry } from "@muse/contract"

import { historyAtom } from "./client.ts"
import { useIsWriter } from "./writer.tsx"
import { automaticText } from "./words.ts"

const openedAt = Date.now()

/** Says what Muse does on its own, with a way to undo it. What it did before is in History. */
export const useAutomaticToasts = (undo: (entry: string) => Promise<void>) => {
  const toasts = Toast.useToastManager()
  const history = useAtomValue(historyAtom)
  const isWriter = useIsWriter()
  const told = useRef(new Set<string>())
  const entries = AsyncResult.isSuccess(history) ? history.value : null

  const tell = useEffectEvent((entries: readonly HistoryEntry[]) => {
    for (const entry of entries.toReversed()) {
      if (entry.action !== "duplicate" && entry.action !== "replace") continue
      if (!entry.undoable || Date.parse(entry.at) < openedAt || told.current.has(entry.id)) continue
      told.current.add(entry.id)
      toasts.add({
        id: entry.id,
        description: automaticText(entry),
        actionProps: {
          children: "Undo",
          onClick: () => {
            toasts.close(entry.id)
            void undo(entry.id)
          },
        },
      })
    }
  })
  useEffect(() => {
    if (entries && isWriter) tell(entries)
  }, [entries, isWriter])
}
