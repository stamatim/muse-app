import { Toast } from "@base-ui/react/toast"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  type InboxTrack,
  type LibraryTrack,
  type Origin,
  type RekordboxMac,
  type RekordboxUse,
  TAG_FIELDS,
  type TagField,
} from "@muse/contract"

import {
  editTagsAtom,
  forgetMacAtom,
  libraryAtom,
  libraryTrackAtom,
  rekordboxMacsAtom,
  takeValueAtom,
} from "./client.ts"
import { Cover } from "./cover.tsx"
import { FieldRows, OriginChip, TagForm } from "./inspector.tsx"
import { isTyping } from "./keys.ts"
import { indexLibrary, searchLibrary, windowOf } from "./library-table.ts"
import { Badge, Button, inputClass, Kbd, SectionTitle } from "./ui.tsx"
import { useIsWriter, useNow } from "./writer.tsx"
import { duration, errorText, macText, missingSentence, rekordboxText, storedName } from "./words.ts"

/** Every row is this tall, so only the ones in view need drawing. */
const ROW_HEIGHT = 52

const NO_TRACKS: readonly LibraryTrack[] = []

const COLUMNS = "grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,8rem)_3rem_3rem] items-center gap-3"

const HINTS = [
  [["/"], "search"],
  [["J", "K", "↑", "↓"], "move"],
  [["E"], "edit tags"],
  [["⌘Z"], "undo"],
  [["⌘K"], "everything else"],
] as const

/** What has been typed for one track, and not saved yet. */
type Draft = { readonly path: string; readonly tags: Partial<Record<TagField, string>> }

/** The searchable table of everything in the Library, with the inspector for the selected track. */
export const Library = ({
  asking,
  onAsk,
  paused,
}: {
  /** The Mac the user is being asked about. */
  asking: string | null
  onAsk: (id: string | null) => void
  /** A dialog or the palette has the keyboard. */
  paused: boolean
}) => {
  const library = useAtomValue(libraryAtom)
  const macs = useAtomValue(rekordboxMacsAtom)
  const tracks = AsyncResult.isSuccess(library) ? library.value : NO_TRACKS
  const shared = AsyncResult.isSuccess(macs) ? macs.value : []
  const isWriter = useIsWriter()
  const toasts = Toast.useToastManager()
  const editTags = useAtomSet(editTagsAtom, { mode: "promiseExit" })
  const takeValue = useAtomSet(takeValueAtom, { mode: "promiseExit" })

  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [text, setText] = useState("")
  // Typing never waits for the table: it catches up a moment later.
  const query = useDeferredValue(text)
  const index = useMemo(() => indexLibrary(tracks), [tracks])
  const found = useMemo(() => searchLibrary(index, query), [index, query])

  const [picked, setPicked] = useState<string | null>(null)
  const [place, setPlace] = useState(0)
  // When the selected track goes, the one that takes its place is next.
  const at = found.findIndex((track) => track.path === picked)
  if (at >= 0 && at !== place) setPlace(at)
  const selectedAt = at >= 0 ? at : Math.min(place, found.length - 1)
  const selected = found[selectedAt] ?? null

  // Only the selected track's tags and Origins are asked for.
  const shownPath = useDeferredValue(selected?.path ?? "")
  const shownResult = useAtomValue(libraryTrackAtom(shownPath))
  const shown =
    AsyncResult.isSuccess(shownResult) && shownResult.value?.path === selected?.path ? shownResult.value : null

  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  /** The save under way. A click can ask for the same one twice. */
  const saving = useRef<Promise<boolean> | null>(null)
  const isEditing = draft !== null && draft.path === selected?.path
  const canEdit = isWriter && !busy && shown?.state === "read"

  const complain = (cause: Cause.Cause<unknown>) =>
    toasts.add({ description: errorText(Cause.squash(cause)), priority: "high" })

  /** Keeps what was typed. False when that failed, so it stays open. */
  const saveDraft = async (now: Draft): Promise<boolean> => {
    const track = shown?.path === now.path ? shown : null
    const edits = Object.fromEntries(
      TAG_FIELDS.flatMap((field) => {
        const typed = now.tags[field]
        return typed === undefined || typed === (track?.tags[field] ?? "") ? [] : [[field, typed || null]]
      }),
    )
    if (track && Object.keys(edits).length > 0) {
      setBusy(true)
      const exit = await editTags({ payload: { path: now.path, edits } })
      setBusy(false)
      if (Exit.isFailure(exit)) {
        complain(exit.cause)
        return false
      }
    }
    // Whatever was typed while that was being saved is still to be saved.
    setDraft((current) => (current === now ? null : current))
    return true
  }

  const save = (): Promise<boolean> => {
    if (!draft) return Promise.resolve(true)
    saving.current ??= saveDraft(draft).finally(() => {
      saving.current = null
    })
    return saving.current
  }

  /** Brings a row into view, by the least scrolling. */
  const reveal = (row: number) => {
    const box = list.current
    if (!box) return
    const top = row * ROW_HEIGHT
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + ROW_HEIGHT > box.scrollTop + box.clientHeight) box.scrollTop = top + ROW_HEIGHT - box.clientHeight
  }

  /** Leaving a track saves what was typed for it. One that won't save is stayed on. */
  const pick = (row: number) => {
    const track = found[row]
    if (!track) return
    const go = () => {
      setPicked(track.path)
      setPlace(row)
      reveal(row)
    }
    if (!draft || draft.path === track.path) return go()
    void save().then((isSaved) => isSaved && go())
  }

  const step = (by: number) => {
    if (found.length > 0) pick(Math.max(0, Math.min(found.length - 1, selectedAt + by)))
  }

  const pageRows = () => Math.max(1, Math.floor((list.current?.clientHeight ?? ROW_HEIGHT) / ROW_HEIGHT) - 1)

  const startEditing = () => {
    if (canEdit && selected) setDraft({ path: selected.path, tags: {} })
  }

  const stopEditing = () => {
    setDraft(null)
    requestAnimationFrame(() => list.current?.focus({ preventScroll: true }))
  }

  const takeOriginValue = async (field: TagField, origin: Origin) => {
    if (!canEdit || !selected) return
    setBusy(true)
    const exit = await takeValue({ payload: { path: selected.path, field, origin } })
    setBusy(false)
    if (Exit.isFailure(exit)) complain(exit.cause)
  }

  // A new search starts at the top, unless the selected track is still in it.
  const isFirstQuery = useRef(true)
  useEffect(() => {
    if (isFirstQuery.current) {
      isFirstQuery.current = false
      return
    }
    const row = found.findIndex((track) => track.path === picked)
    if (row >= 0) return reveal(row)
    setPlace(0)
    if (list.current) list.current.scrollTop = 0
    // Only when the search changes, not each time the Library does.
  }, [query])

  // A track that has left the Library takes its unsaved edits with it.
  const isOrphan = draft !== null && !tracks.some(({ path }) => path === draft.path)
  useEffect(() => {
    if (isOrphan) setDraft(null)
  }, [isOrphan])

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (paused || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    if (isTyping(event.target) || isEditing) return
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    if (key === "/") search.current?.focus()
    else if (key === "j" || key === "ArrowDown") step(1)
    else if (key === "k" || key === "ArrowUp") step(-1)
    else if (key === "PageDown") step(pageRows())
    else if (key === "PageUp") step(-pageRows())
    else if (key === "Home") step(-found.length)
    else if (key === "End") step(found.length)
    else if (key === "e") startEditing()
    else return
    event.preventDefault()
    if (key !== "/" && key !== "e" && document.activeElement === document.body) {
      list.current?.focus({ preventScroll: true })
    }
  })
  useEffect(() => {
    const stop = new AbortController()
    window.addEventListener("keydown", (event) => onKeyDown(event), { signal: stop.signal })
    return () => stop.abort()
  }, [])

  const onSearchKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "Enter") {
      event.preventDefault()
      list.current?.focus({ preventScroll: true })
      if (event.key === "ArrowDown") step(1)
    } else if (event.key === "Escape") {
      event.preventDefault()
      if (text) setText("")
      else list.current?.focus({ preventScroll: true })
    }
  }

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="electrobun-webkit-app-region-drag flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-8 pt-6 pb-4">
          <div>
            <h1 className="text-heading-lg">Library</h1>
            <p role="status" className="text-fg-secondary tabular-nums">
              {query.trim()
                ? `${found.length.toLocaleString("en")} of ${tracks.length.toLocaleString("en")} tracks`
                : `${tracks.length.toLocaleString("en")} ${tracks.length === 1 ? "track" : "tracks"}`}
            </p>
          </div>
          <input
            ref={search}
            type="search"
            aria-label="Search the Library"
            placeholder="Title, artist, label or catalog number"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onSearchKey}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className={`electrobun-webkit-app-region-no-drag w-80 max-w-full ${inputClass}`}
          />
        </header>
        {shared.length > 0 && (
          <div className="px-8 pb-4">
            <Macs macs={shared} asking={asking} onAsk={onAsk} />
          </div>
        )}
        {tracks.length === 0 ? (
          <Empty title="The Library is empty">Approved tracks go here.</Empty>
        ) : found.length === 0 ? (
          <Empty title="Nothing matches">{`No title, artist, label or catalog number has “${query.trim()}” in it.`}</Empty>
        ) : (
          <div className="mx-8 mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card shadow-sm">
            <div
              aria-hidden
              className={`${COLUMNS} shrink-0 border-b border-border-default px-4 py-2 font-mono text-[11px] leading-4 font-medium tracking-[0.04em] text-fg-tertiary uppercase`}
            >
              <span>Track</span>
              <span>Label</span>
              <span>Cat. no.</span>
              <span>rekordbox</span>
              <span>Format</span>
              <span className="text-right">Time</span>
            </div>
            <Rows
              list={list}
              tracks={found}
              selectedAt={selected ? selectedAt : -1}
              onPick={(row) => pick(row)}
              onEdit={startEditing}
            />
          </div>
        )}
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
        <Inspector
          row={selected}
          track={shown}
          typed={isEditing ? draft.tags : null}
          busy={busy}
          canEdit={canEdit}
          onEdit={startEditing}
          onType={(field, typed) => setDraft((now) => now && { ...now, tags: { ...now.tags, [field]: typed } })}
          onSave={() => void save().then((isSaved) => isSaved && stopEditing())}
          onCancel={() => {
            if (!saving.current) stopEditing()
          }}
          onUse={(field, origin) => void takeOriginValue(field, origin)}
        />
      )}
    </>
  )
}

const Empty = ({ title, children }: { title: string; children: string }) => (
  <div className="grid flex-1 place-items-center px-8 text-center">
    <div className="flex max-w-sm flex-col gap-1">
      <p className="text-heading-sm">{title}</p>
      <p className="text-fg-secondary">{children}</p>
    </div>
  </div>
)

/** Draws only the rows in view, so ten thousand scroll as smoothly as ten. */
const Rows = ({
  list,
  tracks,
  selectedAt,
  onPick,
  onEdit,
}: {
  list: RefObject<HTMLDivElement | null>
  tracks: readonly LibraryTrack[]
  selectedAt: number
  onPick: (row: number) => void
  onEdit: () => void
}) => {
  const id = useId()
  const [view, setView] = useState({ scrollTop: 0, height: 0 })

  useLayoutEffect(() => {
    const box = list.current
    if (!box) return
    const measure = () => setView({ scrollTop: box.scrollTop, height: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [list])

  const { start, end } = windowOf({ ...view, rowHeight: ROW_HEIGHT, count: tracks.length })

  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Library tracks"
      tabIndex={0}
      aria-activedescendant={selectedAt >= 0 ? `${id}-${selectedAt}` : undefined}
      onScroll={(event) => {
        const { scrollTop, clientHeight } = event.currentTarget
        setView({ scrollTop, height: clientHeight })
      }}
      className="relative min-h-0 flex-1 overflow-y-auto focus-visible:-outline-offset-2"
    >
      <div className="relative" style={{ height: tracks.length * ROW_HEIGHT }}>
        {tracks.slice(start, end).map((track, i) => {
          const row = start + i
          return (
            <div
              key={track.path}
              id={`${id}-${row}`}
              role="option"
              aria-selected={row === selectedAt}
              onClick={() => onPick(row)}
              onDoubleClick={onEdit}
              style={{ height: ROW_HEIGHT, transform: `translateY(${row * ROW_HEIGHT}px)` }}
              className={`${COLUMNS} absolute inset-x-0 top-0 border-b border-border-subtle px-4 ${
                row === selectedAt ? "bg-sunken" : ""
              }`}
            >
              <Row track={track} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

const Row = ({ track }: { track: LibraryTrack }) => (
  <>
    <div className="min-w-0">
      <div className="truncate text-heading-sm">{track.title ?? track.fileName}</div>
      <div className="truncate text-caption leading-[18px] text-fg-secondary">{track.artist}</div>
    </div>
    <span className="truncate text-body-sm text-fg-secondary">{track.label}</span>
    <span className="truncate font-mono text-caption text-fg-secondary">{track.catalogNumber}</span>
    <span className="min-w-0 truncate">
      {track.rekordbox.state !== "clear" && (
        <Badge tone={track.rekordbox.state === "unknown" ? "warning" : "neutral"}>
          {rekordboxText(track.rekordbox)}
        </Badge>
      )}
    </span>
    <span className="font-mono text-caption text-fg-secondary uppercase">{track.format}</span>
    <span className="text-right font-mono text-caption text-fg-secondary tabular-nums">
      {track.durationSecs === null ? "" : duration(track.durationSecs)}
    </span>
  </>
)

const inRekordbox = (use: RekordboxUse): string =>
  ({
    clear: "Not in rekordbox",
    imported: `On ${new Intl.ListFormat("en").format(use.machines)}`,
    unknown: "Muse can’t tell",
    checking: "Checking",
  })[use.state]

/** The same fields, Origins and editing as the Inbox's. Edits are written into the file where it is. */
const Inspector = ({
  row,
  track,
  typed,
  busy,
  canEdit,
  onEdit,
  onType,
  onSave,
  onCancel,
  onUse,
}: {
  row: LibraryTrack
  /** Null until it has been asked for. */
  track: InboxTrack | null
  typed: Partial<Record<TagField, string>> | null
  busy: boolean
  canEdit: boolean
  onEdit: () => void
  onType: (field: TagField, text: string) => void
  onSave: () => void
  onCancel: () => void
  onUse: (field: TagField, origin: Origin) => void
}) => (
  <aside
    aria-label="Inspector"
    data-track={row.path}
    className="flex w-(--width-aside) shrink-0 flex-col gap-4 overflow-y-auto border-l border-border-default bg-card px-5 py-6"
  >
    <div className="flex items-center gap-3">
      {track ? (
        <Cover track={track} size="full" shelved className="size-16 rounded-lg" />
      ) : (
        <div className="size-16 shrink-0 rounded-lg bg-sunken" />
      )}
      <div className="min-w-0 select-text">
        <div className="text-heading-sm break-words">{track?.tags.title ?? row.title ?? row.fileName}</div>
        <div className="text-body-sm break-words text-fg-secondary">{track?.tags.artist ?? row.artist}</div>
        {track?.coverOrigin && (
          <div className="text-caption text-fg-tertiary">
            Cover <OriginChip origin={track.coverOrigin} />
          </div>
        )}
      </div>
    </div>

    {!track ? (
      <p className="text-body-sm text-fg-secondary">Reading the file.</p>
    ) : typed ? (
      <TagForm
        key={track.path}
        track={track}
        typed={typed}
        busy={busy}
        onType={onType}
        onSave={onSave}
        onCancel={onCancel}
      />
    ) : (
      <>
        <FieldRows track={track} canUse={canEdit} onUse={onUse}>
          <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
            <dt className="text-fg-tertiary">rekordbox</dt>
            <dd className={row.rekordbox.state === "unknown" ? "text-warning-fg" : ""}>{inRekordbox(row.rekordbox)}</dd>
          </div>
          <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-border-subtle py-1.5">
            <dt className="text-fg-tertiary">Format</dt>
            <dd>
              {row.format.toUpperCase()}
              {row.durationSecs !== null && ` · ${duration(row.durationSecs)}`}
            </dd>
          </div>
        </FieldRows>

        <div className="flex flex-col gap-1">
          <SectionTitle>File</SectionTitle>
          <p className="rounded-md bg-sunken px-2 py-1.5 font-mono text-caption leading-[18px] break-all select-text">
            {row.path}
          </p>
        </div>

        <p className="text-body-sm text-fg-secondary">
          {track.state === "unplayable"
            ? "Muse can’t decode this file."
            : track.missing.length > 0
              ? `Still needs ${missingSentence(track.missing)}.`
              : "Has every Required field."}{" "}
          Edits are written into the file where it is, so rekordbox keeps finding it.
        </p>

        <div className="mt-auto flex flex-col gap-2">
          <Button disabled={!canEdit} onClick={onEdit} aria-label={`Edit the tags of ${storedName(row)}`}>
            Edit tags <Kbd>E</Kbd>
          </Button>
        </div>
      </>
    )}
  </aside>
)

const Macs = ({
  macs,
  asking,
  onAsk,
}: {
  macs: readonly RekordboxMac[]
  asking: string | null
  onAsk: (id: string | null) => void
}) => {
  const now = useNow()
  const isWriter = useIsWriter()
  const toasts = Toast.useToastManager()
  const forget = useAtomSet(forgetMacAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)

  const onForget = async ({ id, name }: RekordboxMac) => {
    setBusy(true)
    const exit = await forget({ payload: { id } })
    setBusy(false)
    onAsk(null)
    toasts.add(
      Exit.isFailure(exit)
        ? { description: errorText(Cause.squash(exit.cause)), priority: "high" }
        : { description: `${name} is forgotten` },
    )
  }

  return (
    <section aria-label="rekordbox on your Macs" className="flex flex-col gap-2">
      <SectionTitle>rekordbox on your Macs</SectionTitle>
      <ul className="overflow-hidden rounded-2xl bg-card shadow-sm">
        {macs.map((mac) => (
          <li
            key={mac.id}
            className="flex min-h-14 items-center justify-between gap-4 border-b border-border-subtle px-4 py-2 last:border-b-0"
          >
            <div className="min-w-0">
              <div className="truncate text-heading-sm">{mac.name}</div>
              <div
                className={`text-caption leading-[18px] ${mac.isReadable ? "text-fg-secondary" : "text-warning-fg"}`}
              >
                {asking === mac.id
                  ? "Muse will no longer ask before it replaces files that only this Mac has in rekordbox. If it runs Muse again, it comes back."
                  : macText(mac, now)}
              </div>
            </div>
            {mac.thisMac ? null : asking === mac.id ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" autoFocus disabled={busy} onClick={() => onAsk(null)}>
                  Cancel
                </Button>
                <Button size="sm" disabled={busy || !isWriter} onClick={() => void onForget(mac)}>
                  {`Forget ${mac.name}`}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                disabled={!isWriter}
                onClick={() => onAsk(mac.id)}
                aria-label={`Forget ${mac.name}`}
              >
                Forget
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
