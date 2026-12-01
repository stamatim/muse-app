import { Toast } from "@base-ui/react/toast"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import type { WriterStatus } from "@muse/contract"

import { takeOverAtom, writerAtom } from "./client.ts"
import { Button } from "./ui.tsx"
import { errorText, readOnlyDetail, readOnlyTitle } from "./words.ts"

export const useWriter = (): WriterStatus | null => {
  const status = useAtomValue(writerAtom)
  return AsyncResult.isSuccess(status) ? status.value : null
}

export const useIsWriter = (): boolean => useWriter()?.role === "writer"

/** The time, again every 30 seconds. */
export const useNow = (): number => {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** Why nothing can be changed here, and the way out when there is one. */
export const ReadOnlyBanner = () => {
  const writer = useWriter()
  return writer?.role === "reader" ? <Banner writer={writer} /> : null
}

export const useTakeOver = () => {
  const toasts = Toast.useToastManager()
  const send = useAtomSet(takeOverAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)

  const onTakeOver = async () => {
    setBusy(true)
    const exit = await send({ payload: undefined })
    setBusy(false)
    if (Exit.isFailure(exit)) toasts.add({ description: errorText(Cause.squash(exit.cause)), priority: "high" })
  }
  return { busy, takeOver: () => void onTakeOver() }
}

const Banner = ({ writer }: { writer: WriterStatus }) => {
  const now = useNow()
  const { busy, takeOver } = useTakeOver()

  return (
    <section
      aria-label="Read-only"
      className="electrobun-webkit-app-region-drag flex min-h-14 shrink-0 items-center justify-between gap-4 border-b border-border-default bg-sunken px-8 py-2"
    >
      <div className="min-w-0 text-body-sm">
        <p role="status" className="font-medium">
          {readOnlyTitle(writer)}
        </p>
        <p className="text-fg-secondary">{readOnlyDetail(writer, now)}</p>
      </div>
      {writer.canTakeOver && (
        <div className="electrobun-webkit-app-region-no-drag">
          <Button size="sm" disabled={busy} onClick={takeOver}>
            {writer.lastCheckIn ? "Take over" : "Make changes here"}
          </Button>
        </div>
      )}
    </section>
  )
}
