import { useAtomSubscribe } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Toaster, toast } from "sonner"
import type { BeatportRequest } from "@muse/contract"

import { beatportRequestsAtom } from "./client.ts"
import { beatportRequestText } from "./words.ts"

const show = (result: AsyncResult.AsyncResult<BeatportRequest, unknown>) => {
  if (!AsyncResult.isSuccess(result)) return
  const request = result.value
  const options = { id: request.id }
  const text = beatportRequestText(request)
  if (request.state === "asking") toast.loading(text, options)
  else if (request.state === "done") toast.success(text, options)
  else toast.error(text, { ...options, description: request.problem })
}

/** A toast for each request to Beatport: one while it is asked, then whether it worked. Mounted once. */
export const BeatportToasts = () => {
  useAtomSubscribe(beatportRequestsAtom, show)
  return <Toaster richColors theme="system" position="bottom-right" />
}
