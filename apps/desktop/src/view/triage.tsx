import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { memo, type ReactNode, useEffect, useEffectEvent, useState } from "react"
import type { InboxTrack, Source } from "@muse/contract"

import { ConflictCard } from "./conflict.tsx"
import { Cover } from "./cover.tsx"
import { EnrichmentNotice, isWaitingForYou, useEnrichment } from "./enrichment.tsx"
import { Inspector } from "./inspector.tsx"
import { isTyping } from "./keys.ts"
import { PreviewBar, usePreview } from "./preview.tsx"
import { Badge, Button, Kbd, SectionTitle } from "./ui.tsx"
import type { Filter, TriageState } from "./use-triage.ts"
import {
  candidateDetail,
  cardBadge,
  cardSentence,
  duration,
  fileName,
  placeInInbox,
  relinkSteps,
  trackName,
} from "./words.ts"

const imageIn = (data: DataTransfer | null): File | undefined =>
  [...(data?.files ?? [])].find((file) => file.type.startsWith("image/"))

const FILTERS: readonly (readonly [Filter, string])[] = [
  ["all", "All"],
  ["ready", "Ready"],
  ["attention", "Needs you"],
]

const HINTS = [
  [["J", "K", "↑", "↓"], "move"],
  [["↵"], "approve"],
  [["⇧↵"], "approve all Ready"],
  [["Space"], "preview"],
  [["E"], "edit tags"],
  [["1", "2", "3"], "pick a match"],
  [["F"], "find a match"],
  [["0"], "no match"],
  [["⌘K"], "everything else"],
] as const

export const Triage = ({
  triage,
  paused,
  onEnrichNow,
  onSettings,
}: {
  triage: TriageState
  paused: boolean
  onEnrichNow: () => void
  onSettings: () => void
}) => {
  const { source, filter, counts, shown, selected, list, libraryLeft, can } = triage
  const enrichment = useEnrichment()
  const [dropOn, setDropOn] = useState<string | null>(null)
  const preview = usePreview(triage.say)
  const isAsking = paused || triage.askingTrash !== null

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (isAsking || event.defaultPrevented || event.ctrlKey || event.altKey) return
    const target = event.target as HTMLElement
    if (isTyping(target)) return
    // Finder's own shortcut for Move to Trash. It only ever asks.
    if (event.metaKey && !event.shiftKey && event.key === "Backspace") {
      event.preventDefault()
      if (!event.repeat) triage.askTrash()
      return
    }
    if (event.metaKey) return
    // Elsewhere, Enter and the arrow keys belong to what has the focus.
    const onRow = target === document.body || Boolean(list.current?.contains(target) && target.dataset.track)
    const key = event.key.toLowerCase()
    const isEnter = event.key === "Enter"
    const isNext = key === "j" || (onRow && event.key === "ArrowDown")
    const isPrevious = key === "k" || (onRow && event.key === "ArrowUp")
    if (event.shiftKey) {
      if (!isEnter) return
      event.preventDefault()
      if (!event.repeat) void triage.approveAll()
    } else if (isEnter && onRow) {
      event.preventDefault()
      // Holding the key must not approve track after track.
      if (!event.repeat) void triage.approve()
    } else if (event.key === " " && onRow) {
      event.preventDefault()
      if (!event.repeat) preview.toggle(selected)
    } else if (preview.isOpen && onRow && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault()
      preview.seek(event.key === "ArrowLeft" ? -1 : 1)
    } else if (preview.isOpen && onRow && event.key === "Escape") {
      event.preventDefault()
      preview.stop()
    } else if (isNext || isPrevious) {
      event.preventDefault()
      triage.step(isNext ? 1 : -1)
    } else if (key === "e") {
      event.preventDefault()
      triage.startEditing()
    } else if (key === "f") {
      event.preventDefault()
      triage.startSearch()
    } else if (/^[0-3]$/.test(key)) {
      event.preventDefault()
      // A held key must not answer the next card too.
      if (event.repeat) return
      if (key === "0") triage.decline()
      else triage.pickMatch(Number(key))
    }
  })

  const trackUnder = (event: DragEvent): string | null =>
    (event.target as Element | null)?.closest<HTMLElement>("[data-track]")?.dataset.track ?? selected?.path ?? null

  // Always handled, so a dropped file never replaces the page.
  const onDragOver = useEffectEvent((event: DragEvent) => {
    event.preventDefault()
    setDropOn(event.dataTransfer?.types.includes("Files") ? trackUnder(event) : null)
  })
  const onDrop = useEffectEvent((event: DragEvent) => {
    event.preventDefault()
    setDropOn(null)
    const path = trackUnder(event)
    const image = imageIn(event.dataTransfer)
    if (image && path) triage.setCover(path, image)
    else if (event.dataTransfer?.files.length) triage.wrongDrop()
  })
  const onDragLeave = useEffectEvent((event: DragEvent) => {
    if (!event.relatedTarget) setDropOn(null)
  })
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const image = imageIn(event.clipboardData)
    if (image && selected && !isAsking) triage.setCover(selected.path, image)
  })

  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    window.addEventListener("keydown", (event) => onKeyDown(event), { signal })
    window.addEventListener("dragover", (event) => onDragOver(event), { signal })
    window.addEventListener("dragleave", (event) => onDragLeave(event), { signal })
    window.addEventListener("drop", (event) => onDrop(event), { signal })
    window.addEventListener("paste", (event) => onPaste(event), { signal })
    return () => stop.abort()
  }, [])

  const itemProps = (track: InboxTrack) => ({
    "data-track": track.path,
    tabIndex: track === selected ? 0 : -1,
    "aria-selected": track === selected,
    role: "option",
    onClick: () => triage.select(track.path),
    onFocus: () => triage.pick(track.path),
  })
  const ring = (track: InboxTrack) => (track.path === dropOn ? "outline-2 -outline-offset-2 outline-focus-ring" : "")

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="electrobun-webkit-app-region-drag flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-8 pt-6 pb-4">
          <div>
            <h1 className="text-heading-lg">{source ?? "Inbox"}</h1>
            <p role="status" className="text-fg-secondary tabular-nums">
              {counts.ready} ready · {counts.needsYou} {counts.needsYou === 1 ? "needs" : "need"} you
              {counts.reading > 0 && ` · reading or enriching ${counts.reading}`}
              {libraryLeft !== null &&
                libraryLeft > 0 &&
                ` · checking the Library for duplicates, ${libraryLeft.toLocaleString("en")} to go`}
            </p>
          </div>
          <ToggleGroup
            aria-label="Show"
            value={[filter]}
            onValueChange={([next]) => next && triage.setFilter(next as Filter)}
            className="electrobun-webkit-app-region-no-drag flex gap-0.5 rounded-lg bg-component p-0.5"
          >
            {FILTERS.map(([value, label]) => (
              <Toggle
                key={value}
                value={value}
                className="h-(--control-sm) rounded-md px-2.5 text-body-sm text-fg-secondary transition-colors duration-(--duration-fast) hover:text-fg-primary data-pressed:bg-card data-pressed:font-medium data-pressed:text-fg-primary data-pressed:shadow-sm"
              >
                {label}
              </Toggle>
            ))}
          </ToggleGroup>
        </header>
        <EnrichmentNotice tracks={triage.reading} isWriter={triage.isWriter} onEnrichNow={onEnrichNow} />
        {triage.isEmpty ? (
          <Empty source={source} filter={counts.all > 0 ? filter : "all"} />
        ) : (
          <div
            ref={list}
            role="listbox"
            aria-label="Inbox tracks"
            className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-1 pb-24"
          >
            {shown.conflicts.length > 0 && (
              <Lane title="Sync conflicts in the Library" count={shown.conflicts.length}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {shown.conflicts.map((conflict) => (
                    <div
                      key={conflict.path}
                      role="group"
                      aria-label={`Sync conflict of ${fileName(conflict.original)}`}
                      className={`flex flex-col items-start gap-2 rounded-2xl bg-card p-4 shadow-sm ${conflict.differing.length > 0 ? "col-span-full" : ""}`}
                    >
                      <ConflictCard
                        conflict={conflict}
                        title={fileName(conflict.original)}
                        canSettle={triage.canChange}
                        onKeep={(keep) => triage.resolveConflict(keep, conflict)}
                      />
                    </div>
                  ))}
                </div>
              </Lane>
            )}
            {shown.needsYou.length > 0 && (
              <Lane title="Needs you" count={shown.needsYou.length}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {shown.needsYou.map((track) => (
                    <div
                      key={track.path}
                      {...itemProps(track)}
                      className={`flex flex-col items-start gap-2 rounded-2xl bg-card p-4 ${track.swap || (track.conflict?.differing.length ?? 0) > 0 ? "col-span-full" : ""} ${
                        track === selected ? "shadow-[0_0_0_2px_var(--brand-solid)]" : "shadow-sm"
                      } ${ring(track)}`}
                    >
                      {track.conflict ? (
                        <ConflictCard
                          conflict={track.conflict}
                          title={trackName(track)}
                          canSettle={triage.canChange}
                          onKeep={(keep) => triage.resolveConflict(keep, track.conflict ?? undefined)}
                          inRow
                        />
                      ) : track.state === "unplayable" ? (
                        <UnplayableCard
                          track={track}
                          canTrash={triage.canChange}
                          onTrash={() => triage.askTrash(track.path)}
                        />
                      ) : (
                        <Card track={track} />
                      )}
                    </div>
                  ))}
                </div>
              </Lane>
            )}
            {shown.ready.length > 0 && (
              <Lane
                title="Ready"
                count={shown.ready.length}
                action={
                  <Button
                    size="sm"
                    disabled={!can.approveAll}
                    onClick={() => void triage.approveAll()}
                    aria-label="Approve all Ready"
                  >
                    Approve all <Kbd>⇧↵</Kbd>
                  </Button>
                }
              >
                <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
                  {shown.ready.map((track) => (
                    <div
                      key={track.path}
                      {...itemProps(track)}
                      className={`grid grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_auto_44px] items-center gap-3 border-b border-border-subtle px-4 py-2 focus-visible:-outline-offset-2 [contain-intrinsic-size:auto_57px] [content-visibility:auto] last:border-b-0 ${
                        track === selected ? "bg-sunken" : ""
                      } ${ring(track)}`}
                    >
                      <ReadyRow track={track} />
                    </div>
                  ))}
                </div>
              </Lane>
            )}
            {shown.reading.length > 0 && (
              <Lane title="Reading and enriching" count={shown.reading.length}>
                <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
                  {shown.reading.map((track) => (
                    <div
                      key={track.path}
                      {...itemProps(track)}
                      className={`truncate border-b border-border-subtle px-4 py-2 focus-visible:-outline-offset-2 text-fg-secondary last:border-b-0 ${
                        track === selected ? "bg-sunken" : ""
                      }`}
                    >
                      {track.state !== "read"
                        ? track.fileName
                        : `${trackName(track)} · ${isWaitingForYou(track, enrichment) ? "waits until you enrich it" : "asking Beatport"}`}
                    </div>
                  ))}
                </div>
              </Lane>
            )}
          </div>
        )}
        <PreviewBar preview={preview} />
        <footer
          aria-label="Keyboard shortcuts"
          className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 border-t border-border-default px-8 py-2 text-caption text-fg-secondary"
        >
          {HINTS.map(([keys, label]) => (
            <span key={label} className="flex items-center gap-1 whitespace-nowrap">
              {keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
              {label}
            </span>
          ))}
        </footer>
      </main>
      {selected && (
        <Inspector track={selected} triage={triage} dropping={dropOn === selected.path} onSettings={onSettings} />
      )}
      <TrashDialog triage={triage} />
    </>
  )
}

const Lane = ({
  title,
  count,
  action,
  children,
}: {
  title: string
  count: number
  action?: ReactNode
  children: ReactNode
}) => (
  <div role="group" aria-label={title} className="flex flex-col gap-2">
    <div className="flex items-center justify-between gap-4">
      <SectionTitle>
        {title} · {count}
      </SectionTitle>
      {action}
    </div>
    {children}
  </div>
)

// Typing a tag re-renders the list, so what is in a row is kept.
const Card = memo(({ track }: { track: InboxTrack }) => (
  <>
    <Badge tone="warning">{cardBadge(track)}</Badge>
    <div className="w-full min-w-0">
      <div className="truncate text-heading-sm">{trackName(track)}</div>
      <div className="text-body-sm text-fg-secondary">{cardSentence(track)}</div>
      {track.match?.state === "pick" && (
        <ol className="my-2 flex flex-col gap-1.5">
          {track.match.candidates.map((candidate, i) => (
            <li key={candidate.id} className="flex items-baseline gap-2 text-body-sm">
              <Kbd>{String(i + 1)}</Kbd>
              <span className="min-w-0">
                <span className="block break-words">
                  {candidate.artist} - {candidate.title}
                </span>
                <span className="block text-caption text-fg-secondary tabular-nums">{candidateDetail(candidate)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {track.swap && (
        <ol className="my-2 flex max-w-prose list-decimal flex-col gap-1 pl-5 text-body-sm marker:text-fg-tertiary">
          {relinkSteps(track).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">
        {track.source} · {placeInInbox(track)}
      </div>
    </div>
  </>
))

/** A file that won't decode. It can only leave, for the Trash, and only once the user says so. */
const UnplayableCard = ({
  track,
  canTrash,
  onTrash,
}: {
  track: InboxTrack
  canTrash: boolean
  onTrash: () => void
}) => (
  <>
    <Badge tone="danger">Unplayable</Badge>
    <div className="w-full min-w-0">
      <div className="truncate text-heading-sm">{track.fileName}</div>
      <div className="text-body-sm text-fg-secondary">
        Muse can’t decode this file, so it can’t be processed.
        {track.unplayableReason && ` ${track.unplayableReason}`}
      </div>
      <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">
        {track.source} · {placeInInbox(track)}
      </div>
    </div>
    <Button
      size="sm"
      disabled={!canTrash}
      onClick={onTrash}
      tabIndex={-1}
      aria-label={`Move ${track.fileName} to the Trash…`}
    >
      Move to Trash… <Kbd>⌘⌫</Kbd>
    </Button>
  </>
)

/** Nothing goes to the Trash without this. */
const TrashDialog = ({ triage }: { triage: TriageState }) => {
  const path = triage.askingTrash
  // Kept while the dialog closes, so its words don't change on the way out.
  const [shown, setShown] = useState(path)
  if (path !== null && path !== shown) setShown(path)
  return (
    <AlertDialog.Root open={path !== null} onOpenChange={(isOpen) => !isOpen && triage.cancelTrash()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-(--z-overlay) bg-(--overlay)" />
        <AlertDialog.Viewport className="fixed inset-0 z-(--z-modal) flex items-start justify-center px-4 pt-[18vh] pb-4">
          <AlertDialog.Popup className="flex w-full max-w-[400px] flex-col gap-4 rounded-2xl bg-modal p-6 shadow-lg">
            <AlertDialog.Title className="text-heading-lg break-words">
              Move {fileName(shown ?? "")} to the Trash?
            </AlertDialog.Title>
            <AlertDialog.Description className="text-body-sm text-fg-secondary">
              Muse can’t decode it, so it can’t be processed. It goes to the Trash, not away for good: Finder can put it
              back until you empty the Trash.
            </AlertDialog.Description>
            {/* Cancel comes first, so it has the focus: Enter alone never sends a file away. */}
            <div className="flex justify-end gap-2">
              <AlertDialog.Close render={<Button disabled={triage.busy} />}>Cancel</AlertDialog.Close>
              <Button variant="primary" disabled={triage.busy} onClick={() => void triage.confirmTrash()}>
                Move to Trash
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

const ReadyRow = memo(({ track }: { track: InboxTrack }) => (
  <>
    <Cover track={track} size="small" className="size-10 rounded-md" />
    <div className="min-w-0">
      <div className="truncate text-heading-sm">{trackName(track)}</div>
      <div className="truncate font-mono text-caption leading-[18px] text-fg-tertiary">{track.targetName}</div>
    </div>
    <div className="truncate text-body-sm text-fg-secondary">
      {track.keeper ? (
        <Badge tone="warning">In the Library</Badge>
      ) : (
        [track.tags.label, track.tags.catalogNumber].filter(Boolean).join(" · ")
      )}
    </div>
    <Badge>{track.source}</Badge>
    <span className="text-right font-mono text-caption text-fg-secondary tabular-nums">
      {track.durationSecs === null ? "" : duration(track.durationSecs)}
    </span>
  </>
))

const Empty = ({ source, filter }: { source: Source | null; filter: Filter }) => (
  <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
    <div className="flex max-w-sm flex-col gap-1">
      {filter === "all" ? (
        <>
          <p className="text-heading-sm">{source ? `Nothing from ${source}` : "The Inbox is empty"}</p>
          <p className="text-fg-secondary">
            Files you add to <span className="font-mono text-body-sm">Inbox/{source ?? "Downtify"}</span> appear here on
            their own.
          </p>
        </>
      ) : (
        <p className="text-heading-sm">{filter === "ready" ? "Nothing is Ready" : "Nothing needs you"}</p>
      )}
    </div>
  </div>
)
