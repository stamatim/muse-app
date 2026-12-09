import { Toast } from "@base-ui/react/toast"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"

import { coldStorageAtom, restoreAtom } from "./client.ts"
import { Button, SectionTitle } from "./ui.tsx"
import { useIsWriter } from "./writer.tsx"
import { storedName, coldSentence, duration, errorText, fileName } from "./words.ts"

const GROUPS = [
  ["Duplicates", "duplicate"],
  ["Replaced", "replaced"],
  ["Old versions", "version"],
  ["Conflicts", "conflict"],
  ["Other files", null],
] as const

export const useRestore = (onUndo: (entry: string) => Promise<void>) => {
  const toasts = Toast.useToastManager()
  const restoreTrack = useAtomSet(restoreAtom, { mode: "promiseExit" })
  const [restoring, setRestoring] = useState(false)

  const restore = async (from: string) => {
    setRestoring(true)
    const exit = await restoreTrack({ payload: { path: from } })
    setRestoring(false)
    if (Exit.isFailure(exit)) {
      toasts.add({ description: errorText(Cause.squash(exit.cause)), priority: "high" })
      return
    }
    const { path, entry } = exit.value
    toasts.add({
      id: entry,
      description: `${fileName(path)} is back in the Inbox`,
      actionProps: {
        children: "Undo",
        onClick: () => {
          toasts.close(entry)
          void onUndo(entry)
        },
      },
    })
  }
  return { restoring, restore: (path: string) => void restore(path) }
}

export const ColdStorage = ({ onUndo }: { onUndo: (entry: string) => Promise<void> }) => {
  const cold = useAtomValue(coldStorageAtom)
  const isWriter = useIsWriter()
  const { restoring, restore } = useRestore(onUndo)
  const tracks = AsyncResult.isSuccess(cold) ? cold.value : []

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
        <h1 className="text-heading-lg">Cold storage</h1>
        <p className="text-fg-secondary">Files Muse keeps but doesn’t use. Restoring moves one back to the Inbox.</p>
      </header>
      {tracks.length === 0 ? (
        <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
          <div className="flex max-w-sm flex-col gap-1">
            <p className="text-heading-sm">Cold storage is empty</p>
            <p className="text-fg-secondary">
              Duplicates, replaced files, old Versions and the losing side of Sync conflicts go here instead of being
              deleted.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-1 pb-24">
          {GROUPS.map(([title, reason]) => {
            const group = tracks.filter((track) => track.reason === reason)
            if (group.length === 0) return null
            return (
              <section key={title} aria-label={title} className="flex flex-col gap-2">
                <SectionTitle>{`${title} · ${group.length}`}</SectionTitle>
                <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
                  {group.map((track) => (
                    <li
                      key={track.path}
                      className="grid min-h-14 grid-cols-[minmax(0,1fr)_48px_44px_auto] items-center gap-3 border-b border-border-subtle px-4 py-2 [contain-intrinsic-size:auto_57px] [content-visibility:auto] last:border-b-0"
                    >
                      <div className="min-w-0 select-text">
                        <div className="truncate text-heading-sm">{storedName(track)}</div>
                        <div className="truncate text-caption leading-[18px] text-fg-secondary">
                          {coldSentence(track)}
                        </div>
                        <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">
                          {track.path}
                        </div>
                      </div>

                      <span className="font-mono text-caption text-fg-secondary uppercase">{track.format}</span>
                      <span className="text-right font-mono text-caption text-fg-secondary tabular-nums">
                        {track.durationSecs === null ? "" : duration(track.durationSecs)}
                      </span>
                      <Button
                        size="sm"
                        disabled={!isWriter || restoring}
                        onClick={() => restore(track.path)}
                        aria-label={`Restore ${storedName(track)}`}
                      >
                        Restore
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}
