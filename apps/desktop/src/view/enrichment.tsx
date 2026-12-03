import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useEffect } from "react"
import type { EnrichmentMode, EnrichmentStatus, InboxTrack } from "@muse/contract"

import { useBeatport } from "./beatport.tsx"
import { useSpotify } from "./spotify.tsx"
import { enrichmentAtom, enrichNowAtom, openedInboxAtom, setEnrichmentModeAtom } from "./client.ts"
import { Button } from "./ui.tsx"
import { beatportProblem, enrichmentWait, errorText, spotifyProblem } from "./words.ts"

/** Null until the domain has said. */
export const useEnrichment = (): EnrichmentStatus | null => {
  const status = useAtomValue(enrichmentAtom)
  return AsyncResult.isSuccess(status) ? status.value : null
}

/** Whether a track waits for the user to ask for Enrichment, rather than for Muse to get to it. */
export const isWaitingForYou = (track: InboxTrack, status: EnrichmentStatus | null): boolean =>
  status?.waiting.includes(track.path) ?? false

/** Tells the domain each time the Inbox is opened, which is when Enrichment runs `on open`. */
export const useOpenedInbox = (isOpen: boolean) => {
  const opened = useAtomSet(openedInboxAtom)
  useEffect(() => {
    if (isOpen) opened({ payload: undefined })
  }, [isOpen, opened])
}

export const useEnrichmentActions = (onProblem: (text: string) => void) => {
  const setMode = useAtomSet(setEnrichmentModeAtom, { mode: "promiseExit" })
  const enrichNow = useAtomSet(enrichNowAtom, { mode: "promiseExit" })
  const report = (exit: Exit.Exit<unknown, unknown>) => {
    if (Exit.isSuccess(exit)) return
    const error = Cause.squash(exit.cause) as { _tag?: string; reason?: unknown }
    onProblem(
      error?._tag === "ChangeFailed" ? `Muse couldn’t keep that setting. ${String(error.reason)}` : errorText(error),
    )
  }
  return {
    setMode: async (mode: EnrichmentMode) => report(await setMode({ payload: { mode } })),
    enrichNow: async () => report(await enrichNow({ payload: undefined })),
  }
}

/**
 * Why tracks in the Inbox wait, in plain words: Beatport or Spotify can't be reached or won't take the user, or
 * Enrichment waits for the user to ask.
 */
export const EnrichmentNotice = ({
  tracks,
  isWriter,
  onEnrichNow,
}: {
  tracks: readonly InboxTrack[]
  isWriter: boolean
  onEnrichNow: () => void
}) => {
  const beatport = useBeatport()
  const spotify = useSpotify()
  const status = useEnrichment()
  const problem = (beatport && beatportProblem(beatport)) || (spotify && spotifyProblem(spotify))
  const waiting = status ? tracks.filter((track) => isWaitingForYou(track, status)).length : 0
  const wait = status && enrichmentWait(status, waiting)
  if (!problem && !wait) return null
  return (
    <div className="flex flex-col gap-1 px-8 pb-3">
      {problem && (
        <p role="status" className="text-warning-fg">
          {problem}
        </p>
      )}
      {wait && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-fg-secondary">
          {wait}
          {isWriter && (
            <Button size="sm" onClick={onEnrichNow}>
              Enrich now
            </Button>
          )}
        </p>
      )}
    </div>
  )
}
