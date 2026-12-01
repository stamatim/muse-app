import { Toast } from "@base-ui/react/toast"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"

import { undoAtom } from "./client.ts"
import { errorText, refusedText, undoneText } from "./words.ts"

/** Undoes one action, or the last one for null, and says what happened. */
export const useUndo = () => {
  const toasts = Toast.useToastManager()
  const undo = useAtomSet(undoAtom, { mode: "promiseExit" })
  return async (entry: string | null): Promise<void> => {
    const exit = await undo({ payload: { entry } })
    if (Exit.isSuccess(exit)) {
      // The toast that offered this undo, if it is still up.
      toasts.close(exit.value.id)
      if (exit.value.batch) toasts.close(exit.value.batch)
      toasts.add({ description: undoneText(exit.value) })
      if (exit.value.refused.length > 0) {
        toasts.add({ description: refusedText(exit.value.refused), priority: "high" })
      }
    } else {
      toasts.add({ description: errorText(Cause.squash(exit.cause)), priority: "high" })
    }
  }
}
