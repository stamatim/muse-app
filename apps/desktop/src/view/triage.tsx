import { Toast } from "@base-ui/react/toast"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { type InboxTrack, MAX_COVER_BYTES, type Source, type SwapChoice } from "@muse/contract"

import { approveAtom, resolveCardAtom, setCoverAtom } from "./client.ts"
import { Cover } from "./cover.tsx"
import { Inspector } from "./inspector.tsx"
import { Badge, SectionTitle } from "./ui.tsx"
import { useIsWriter } from "./writer.tsx"
import {
  duration,
  errorText,
  fileName,
  missingBadge,
  missingSentence,
  placeInInbox,
  relinkSteps,
  swapBadge,
  swappedText,
  swapSentence,
  trackName,
} from "./words.ts"

const imageIn = (data: DataTransfer | null): File | undefined =>
  [...(data?.files ?? [])].find((file) => file.type.startsWith("image/"))

/** Approving, and everything that can follow from it. */
const useActions = (undo: (entry: string) => Promise<void>) => {
  const toasts = Toast.useToastManager()
  const approve = useAtomSet(approveAtom, { mode: "promiseExit" })
  const resolveCard = useAtomSet(resolveCardAtom, { mode: "promiseExit" })
  const setCover = useAtomSet(setCoverAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)

  const complain = (cause: Cause.Cause<unknown>) =>
    toasts.add({ description: errorText(Cause.squash(cause)), priority: "high" })

  return {
    busy,
    approve: async (track: InboxTrack): Promise<boolean> => {
      setBusy(true)
      const exit = await approve({ payload: { path: track.path } })
      setBusy(false)
      if (Exit.isFailure(exit)) {
        complain(exit.cause)
        return false
      }
      const { path, entry } = exit.value
      toasts.add({
        id: entry,
        description: `${path.replace(/^Library\//, "")} moved to the Library${track.keeper ? ", the old Keeper to Cold storage" : ""}`,
        actionProps: {
          children: "Undo",
          onClick: () => {
            toasts.close(entry)
            void undo(entry)
          },
        },
      })
      return true
    },
    resolve: async (track: InboxTrack, choice: SwapChoice) => {
      if (!track.keeper) return
      setBusy(true)
      const exit = await resolveCard({ payload: { path: track.path, choice, keeper: track.keeper } })
      setBusy(false)
      if (Exit.isFailure(exit)) {
        complain(exit.cause)
        return
      }
      const { path, entry } = exit.value
      toasts.add({
        id: entry,
        description: choice === "swap" ? swappedText(track, path) : `${fileName(track.path)} moved to Cold storage`,
        // Relinking is still to be done, so that one stays longer.
        ...(choice === "swap" ? { timeout: 30_000 } : {}),
        actionProps: {
          children: "Undo",
          onClick: () => {
            toasts.close(entry)
            void undo(entry)
          },
        },
      })
    },
    setCover: async (path: string, file: File) => {
      // Checked here as well, so a huge file is never sent.
      if (file.size > MAX_COVER_BYTES) {
        toasts.add({ description: errorText({ _tag: "CoverRejected", reason: "too large" }), priority: "high" })
        return
      }
      const exit = await setCover({ payload: { path, image: new Uint8Array(await file.arrayBuffer()) } })
      if (Exit.isFailure(exit)) complain(exit.cause)
    },
    wrongDrop: () => toasts.add({ description: "Drop an image to set a cover.", priority: "high" }),
  }
}

export const Triage = ({
  source,
  tracks,
  libraryLeft,
  onUndo,
}: {
  source: Source | null
  tracks: readonly InboxTrack[]
  libraryLeft: number | null
  onUndo: (entry: string) => Promise<void>
}) => {
  const needsYou = tracks.filter((track) => track.lane === "attention")
  const ready = tracks.filter((track) => track.lane === "ready")
  const reading = tracks.filter((track) => track.lane === null)
  const order = [...needsYou, ...ready, ...reading]

  const [picked, setPicked] = useState<string | null>(null)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const selected = order.find((track) => track.path === picked) ?? order[0] ?? null
  const list = useRef<HTMLDivElement>(null)
  const actions = useActions(onUndo)
  const isWriter = useIsWriter()

  const select = (path: string) => {
    setPicked(path)
    const row = list.current?.querySelector<HTMLElement>(`[data-track="${CSS.escape(path)}"]`)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: "nearest" })
  }

  const approve = async (track: InboxTrack) => {
    if (!isWriter || libraryLeft !== 0 || actions.busy || track.lane !== "ready") return
    const at = ready.indexOf(track)
    const next = ready[at + 1] ?? ready[at - 1]
    if ((await actions.approve(track)) && next) select(next.path)
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !selected) return
    const target = event.target as HTMLElement
    const onRow = target === document.body || list.current?.contains(target)
    if (!onRow) return
    if (event.key === "Enter") {
      event.preventDefault()
      // Holding the key must not approve track after track.
      if (!event.repeat) void approve(selected)
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const next = order[order.indexOf(selected) + (event.key === "ArrowDown" ? 1 : -1)]
      if (next) select(next.path)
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
    if (image && path) void actions.setCover(path, image)
    else if (event.dataTransfer?.files.length) actions.wrongDrop()
  })
  const onDragLeave = useEffectEvent((event: DragEvent) => {
    if (!event.relatedTarget) setDropOn(null)
  })
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const image = imageIn(event.clipboardData)
    if (image && selected) void actions.setCover(selected.path, image)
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
    onClick: () => select(track.path),
    onFocus: () => setPicked(track.path),
  })
  const ring = (track: InboxTrack) => (track.path === dropOn ? "outline-2 -outline-offset-2 outline-focus-ring" : "")

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="electrobun-webkit-app-region-drag px-8 pt-6 pb-4">
          <h1 className="text-heading-lg">{source ?? "Inbox"}</h1>
          <p role="status" className="text-fg-secondary tabular-nums">
            {ready.length} ready · {needsYou.length} {needsYou.length === 1 ? "needs" : "need"} you
            {reading.length > 0 && ` · reading ${reading.length}`}
            {libraryLeft !== null &&
              libraryLeft > 0 &&
              ` · checking the Library for duplicates, ${libraryLeft.toLocaleString("en")} to go`}
          </p>
        </header>
        {order.length === 0 ? (
          <Empty source={source} />
        ) : (
          <div
            ref={list}
            role="listbox"
            aria-label="Inbox tracks"
            className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-1 pb-24"
          >
            {needsYou.length > 0 && (
              <Lane title="Needs you" count={needsYou.length}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {needsYou.map((track) => (
                    <div
                      key={track.path}
                      {...itemProps(track)}
                      className={`flex flex-col items-start gap-2 rounded-2xl bg-card p-4 ${track.swap ? "col-span-full" : ""} ${
                        track === selected ? "shadow-[0_0_0_2px_var(--brand-solid)]" : "shadow-sm"
                      } ${ring(track)}`}
                    >
                      <Card track={track} />
                    </div>
                  ))}
                </div>
              </Lane>
            )}
            {ready.length > 0 && (
              <Lane title="Ready" count={ready.length}>
                <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
                  {ready.map((track) => (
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
            {reading.length > 0 && (
              <Lane title="Reading" count={reading.length}>
                <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
                  {reading.map((track) => (
                    <div
                      key={track.path}
                      {...itemProps(track)}
                      className={`truncate border-b border-border-subtle px-4 py-2 focus-visible:-outline-offset-2 text-fg-secondary last:border-b-0 ${
                        track === selected ? "bg-sunken" : ""
                      }`}
                    >
                      {track.fileName}
                    </div>
                  ))}
                </div>
              </Lane>
            )}
          </div>
        )}
      </main>
      {selected && (
        <Inspector
          track={selected}
          busy={actions.busy}
          readOnly={!isWriter}
          libraryRead={libraryLeft === 0}
          dropping={dropOn === selected.path}
          onApprove={() => void approve(selected)}
          onResolve={(choice) => void actions.resolve(selected, choice)}
        />
      )}
    </>
  )
}

const Lane = ({ title, count, children }: { title: string; count: number; children: ReactNode }) => (
  <div role="group" aria-label={title} className="flex flex-col gap-2">
    <SectionTitle>
      {title} · {count}
    </SectionTitle>
    {children}
  </div>
)

const Card = ({ track }: { track: InboxTrack }) => (
  <>
    {track.state === "unplayable" ? (
      <Badge tone="danger">Unplayable</Badge>
    ) : (
      <Badge tone="warning">{track.swap ? swapBadge(track.swap) : missingBadge(track.missing)}</Badge>
    )}
    <div className="w-full min-w-0">
      <div className="truncate text-heading-sm">{trackName(track)}</div>
      <div className="text-body-sm text-fg-secondary">
        {track.state === "unplayable"
          ? "Muse can’t decode this file."
          : track.swap
            ? swapSentence(track)
            : `Needs ${missingSentence(track.missing)}.`}
      </div>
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
)

const ReadyRow = ({ track }: { track: InboxTrack }) => (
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
)

const Empty = ({ source }: { source: Source | null }) => (
  <div className="grid flex-1 place-items-center px-8 pb-24 text-center">
    <div className="flex max-w-sm flex-col gap-1">
      <p className="text-heading-sm">{source ? `Nothing from ${source}` : "The Inbox is empty"}</p>
      <p className="text-fg-secondary">
        Files you add to <span className="font-mono text-body-sm">Inbox/{source ?? "Downtify"}</span> appear here on
        their own.
      </p>
    </div>
  </div>
)
