import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import type { HistoryEntry } from "@muse/contract"

import { historyAtom } from "./client.ts"
import { Badge, Button, SectionTitle } from "./ui.tsx"
import { useIsWriter } from "./writer.tsx"
import { actionText, dayOf, fileName, timeOf } from "./words.ts"

const byDay = (entries: readonly HistoryEntry[]): readonly (readonly [string, readonly HistoryEntry[]])[] => [
  ...Map.groupBy(entries, (entry) => dayOf(entry.at)),
]

export const History = ({ onUndo }: { onUndo: (entry: string) => Promise<void> }) => {
  const history = useAtomValue(historyAtom)
  const isWriter = useIsWriter()
  const [undoing, setUndoing] = useState<string | null>(null)
  const entries = AsyncResult.isSuccess(history) ? history.value : []

  const undo = async (entry: string) => {
    setUndoing(entry)
    await onUndo(entry)
    setUndoing(null)
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
        <h1 className="text-heading-lg">History</h1>
        <p className="text-fg-secondary">What Muse did to your files. ⌘Z undoes the last action.</p>
      </header>
      {entries.length === 0 ? (
        <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
          <div className="flex max-w-sm flex-col gap-1">
            <p className="text-heading-sm">Nothing yet</p>
            <p className="text-fg-secondary">Every move, rename and tag change appears here.</p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-1 pb-24">
          {byDay(entries).map(([day, entries]) => (
            <section key={day} aria-label={day} className="flex flex-col gap-2">
              <SectionTitle>{day}</SectionTitle>
              <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
                {entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="grid min-h-14 grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 border-b border-border-subtle px-4 py-2 [contain-intrinsic-size:auto_57px] [content-visibility:auto] last:border-b-0"
                  >
                    <time dateTime={entry.at} className="font-mono text-caption text-fg-secondary tabular-nums">
                      {timeOf(entry.at)}
                    </time>
                    <Row entry={entry} />
                    {entry.undoable ? (
                      <Button
                        size="sm"
                        disabled={!isWriter || undoing !== null}
                        onClick={() => void undo(entry.id)}
                        aria-label={`Undo: ${actionText(entry)} ${fileName(entry.to)}`}
                      >
                        Undo
                      </Button>
                    ) : entry.state === "failed" ? (
                      <Badge tone="danger">Didn’t finish</Badge>
                    ) : entry.state === "undone" ? (
                      <Badge>Undone</Badge>
                    ) : entry.action === "trash" ? (
                      // Finder's Put Back undoes it.
                      <Badge>In the Trash</Badge>
                    ) : (
                      // It has moved again since, so that move has the Undo button.
                      <Badge>Moved since</Badge>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  )
}

const Row = ({ entry }: { entry: HistoryEntry }) => (
  <div className="min-w-0 select-text">
    <div className="flex min-w-0 items-baseline gap-2">
      <span className="truncate text-heading-sm">{fileName(entry.state === "failed" ? entry.from : entry.to)}</span>
      <span className="shrink-0 text-fg-secondary">{actionText(entry)}</span>
    </div>
    {entry.state === "failed" ? (
      <div className="text-body-sm break-words text-fg-secondary">{entry.reason}</div>
    ) : (
      <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">
        {entry.from === entry.to ? entry.to : `from ${entry.from}`}
        {entry.replaced && ` · in place of ${entry.replaced}`}
      </div>
    )}
  </div>
)
