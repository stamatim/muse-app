import { useWindowSize } from "@gpuix/react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  formatDuration,
  formatIdentifyStatus,
  formatIngestStatus,
  formatQualityBadge,
  formatCancelled,
  formatSource,
  isJobCancelled,
  pendingNearMisses,
  trackArtistLine,
  trackTitle,
  type AppSettings,
  type NearMissDecision,
  type NearMissRecord,
  type Room,
  type SchemaField,
  type TrackRecord,
  type TrackSort,
} from "@muse/domain"

import { a11y, trackRowLabel } from "./a11y.ts"
import { actionLabel, nextActionPhase, shouldClearFeedback, type ActionPhase } from "./action-state.ts"
import { interpretKey, seekTarget } from "./app-keys.ts"
import { interpretMenuKey } from "./menu-nav.ts"
import { isNavigationKey, setFocusModality, useChromeFocused, useKeyboardModality } from "./chrome-focus.ts"
import { buildPaletteCommands } from "./command-palette.ts"
import { Button } from "./components/ui/button.tsx"
import { CommandPalette } from "./components/ui/command-palette.tsx"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { EmptyState } from "./components/ui/empty-state.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { SearchField, TextField } from "./components/ui/field.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { ActionMenu } from "./components/ui/menu.tsx"
import { Page } from "./components/ui/page.tsx"
import { ProgressBar } from "./components/ui/progress.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
import { ResizeHandle } from "./components/ui/resize-handle.tsx"
import { SectionCard } from "./components/ui/section-card.tsx"
import { Segmented } from "./components/ui/segmented.tsx"
import { SELECTION_BAR_FULL_MIN, SelectionBar } from "./components/ui/selection-bar.tsx"
import { SortMenu } from "./components/ui/sort-menu.tsx"
import { Toaster } from "./components/ui/toaster.tsx"
import { covers } from "./cover-cache.ts"
import { debounce } from "./debounce.ts"
import {
  dirtyConfirmDetail,
  dirtyConfirmTitle,
  inspectorDraftDirty,
  leavingDirtyTrack,
  requestDirtyConfirm,
  type PendingDirty,
} from "./dirty-guard.ts"
import {
  folderPickHint,
  inboxRefreshFail,
  ingestUrlHint,
  inspectorShortcutLabel,
  recoverStatus,
  roomEmptyDetail,
  roomEmptyTitle,
  searchEmptyDetail,
  searchEmptyTitle,
  statusAnnounce,
} from "./empty-copy.ts"
import { coverMime, coverPickHint, isCoverFile, pickCoverFile } from "./file-picker.ts"
import { copyText, revealPath } from "./host-actions.ts"
import { Divider } from "./components/ui/divider.tsx"
import { ListRow } from "./components/ui/list-row.tsx"
import { SidebarRow } from "./components/ui/sidebar-row.tsx"
import { Toggle } from "./components/ui/toggle.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { pickFolder } from "./folder-picker.ts"
import {
  clickModsFromEvent,
  clickSelect,
  emptySelection,
  isSelected,
  moveSelect,
  moveToEdge,
  pruneSelection,
  revealIndex,
  sameSelection,
  selectAll,
  type Selection,
} from "./list-selection.ts"
import {
  expireToasts,
  pushToast,
  statusFromToasts,
  type Toast,
} from "./toast-queue.ts"
import {
  actionsForTracks,
  bulkFailureDetail,
  bulkTrashDetail,
  bulkTrashTitle,
  ingestUrlLooksValid,
  summarizeBulk,
  type TrackActionId,
} from "./track-actions.ts"
import { decideTrash, requestTrashConfirm, requestTrashConfirmMany, type PendingTrash } from "./trash-confirm.ts"
import {
  applyResize,
  INSPECTOR_MAX,
  INSPECTOR_MIN,
  resolveInspectorWidth,
  resolveSidebarWidth,
  SIDEBAR_EDGE,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
} from "./pane-resize.ts"
import {
  advanceQueue,
  clearQueued,
  cycleRepeat,
  dropQueuePath,
  emptyQueue,
  jumpQueued,
  moveQueued,
  playFromList,
  pruneQueue,
  queueAdd,
  queuePlayNext,
  removeQueued,
  restoreQueue,
  retargetQueue,
  retreatQueue,
  setShuffle,
  snapshotQueue,
  upcoming,
  type PlayQueue,
  type QueueStep,
} from "./play-queue.ts"
import { clampSpeed } from "./playback-speed.ts"
import { PlayerBar } from "./player-bar.tsx"
import { PLAYER_MIN } from "./player-chrome.ts"
import { clampVolume, player, retargetPlayback, seekIfLoaded, stopIfPlaying, togglePlayback, tryPlayPath } from "./player-runtime.ts"
import { formatProgress, inboxRefreshNote, INBOX_REFRESH_MS, nextStatusAfterRefresh } from "./job-status.ts"
import {
  loadPlayQueue,
  MuseSession,
  openSession,
  readAppSettings,
  saveAppSettings,
  savePlayQueue,
  SettingsCorrupt,
} from "./runtime.ts"
import { Container } from "./components/ui/container.tsx"
import { HStack, VStack } from "./components/ui/stack.tsx"
import { capturePointer, hitBox } from "./hit.ts"
import { EDGE_INSET, GAP, stackStyle } from "./layout.ts"
import { paneColumn, scrollY, scrollYGrow } from "./scroll.ts"
import { color, fill, measure, radius, space, stroke, TITLEBAR_CLEARANCE } from "./theme.ts"

type View = Room | "settings"

/** Right inset after a row's "…" slot, so its glyph sits near the pane's right spine. */
const ROW_TRAIL = GAP.md - stroke.hairline
/** Extra air between the right-aligned Time column and the left-aligned Quality column. */
const QUALITY_GUTTER = GAP.md

type PendingUndo =
  | { kind: "trash"; items: { original: string; trashed: string }[] }
  | { kind: "relocate"; items: { path: string; room: Room }[] }

const VIEWS: { id: View; label: string; icon: "inbox" | "collection" | "dj" | "cold" | "settings" }[] = [
  { id: "inbox", label: "Inbox", icon: "inbox" },
  { id: "collection", label: "Collection", icon: "collection" },
  { id: "dj", label: "DJ library", icon: "dj" },
  { id: "cold", label: "Cold storage", icon: "cold" },
  { id: "settings", label: "Settings", icon: "settings" },
]

const emptyTags = {
  title: "",
  artist: "",
  albumArtist: "",
  album: "",
  date: "",
  trackNumber: "",
  genres: "",
  remixer: "",
  label: "",
}

export function MuseApp() {
  const [settings, setSettings] = useState<AppSettings>({})
  const [session, setSession] = useState<MuseSession | null>(null)
  const [view, setView] = useState<View>("inbox")
  const [query, setQuery] = useState("")
  const [searchDraft, setSearchDraft] = useState("")
  const [sortBy, setSortBy] = useState<TrackSort>("artist")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [selection, setSelection] = useState<Selection>(emptySelection)
  const selectedPath = selection.anchor
  const [typing, setTyping] = useState(0)
  const chromeFocused = useChromeFocused()
  /** Focus rings paint only after keyboard navigation, never after a click. */
  const keyboardNav = useKeyboardModality()
  const markTyping = (focused: boolean) => setTyping((count) => Math.max(0, count + (focused ? 1 : -1)))
  const [tags, setTags] = useState(emptyTags)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [schema, setSchema] = useState<SchemaField[]>([])
  const [ingestUrl, setIngestUrl] = useState("")
  const [coverPath, setCoverPath] = useState("")
  const [coverTick, setCoverTick] = useState(0)
  const [newFieldKey, setNewFieldKey] = useState("")
  const [newFieldLabel, setNewFieldLabel] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState("Ready")
  const [runningJob, setRunningJob] = useState<string | null>(null)
  const busy = Boolean(runningJob)
  const [tick, setTick] = useState(0)
  const [listStart, setListStart] = useState(0)
  const [nowPlaying, setNowPlaying] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [queue, setQueue] = useState<PlayQueue>(() => emptyQueue())
  const [queueReady, setQueueReady] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState<number>(measure.sidebar)
  const [inspectorWidth, setInspectorWidth] = useState<number>(measure.inspector)
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  /** The first read can land before the window has a size; do not clamp to a phantom 0px window. */
  const sized = windowWidth > 0
  /** The sidebar may never squeeze the player bar below the width it fits in. */
  const sidebarMax = sized
    ? Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, windowWidth - SIDEBAR_EDGE - PLAYER_MIN))
    : SIDEBAR_MAX
  const sidebarShown = Math.min(sidebarWidth, sidebarMax)
  const mainWidth = sized ? windowWidth - sidebarShown - SIDEBAR_EDGE : Number.POSITIVE_INFINITY
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false)
  const [downloadPhase, setDownloadPhase] = useState<ActionPhase>("idle")
  const [resizing, setResizing] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [trashAsk, setTrashAsk] = useState<PendingTrash | null>(null)
  const [dirtyAsk, setDirtyAsk] = useState<PendingDirty | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [coverHint, setCoverHint] = useState<string | null>(null)
  const afterDirty = useRef<(() => void) | null>(null)
  /** Undo payloads keyed by their toast action id, so each Undo reverts its own move. */
  const undos = useRef(new Map<string, PendingUndo>())
  const undoSeq = useRef(0)
  const stashUndo = (undo: PendingUndo) => {
    undoSeq.current += 1
    const id = `undo-${undoSeq.current}`
    undos.current.set(id, undo)
    return id
  }
  const abortRef = useRef<AbortController | null>(null)
  const progressRef = useRef<{ done: number; total: number }>({ done: 0, total: 0 })
  const [reviews, setReviews] = useState<NearMissRecord[]>([])
  const scrubMove = useRef<((x: number) => void) | null>(null)
  const scrubEnd = useRef<(() => void) | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const resizeDrag = useRef<{ kind: "sidebar" | "inspector"; startX: number; startW: number } | null>(null)
  const sidebarWidthRef = useRef(sidebarWidth)
  const inspectorWidthRef = useRef(inspectorWidth)
  sidebarWidthRef.current = sidebarWidth
  inspectorWidthRef.current = inspectorWidth
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const applySearch = useMemo(
    () =>
      debounce((value: string) => {
        setQuery(value)
        setListStart(0)
      }, 150),
    [],
  )
  useEffect(() => () => applySearch.cancel(), [applySearch])

  const clearSearch = () => {
    applySearch.cancel()
    setSearchDraft("")
    setQuery("")
  }

  useEffect(() => covers.subscribe(() => setCoverTick((value) => value + 1)), [])

  useEffect(() => {
    const id = setInterval(() => setToasts((queue) => expireToasts(queue)), 250)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (downloadPhase !== "success" && downloadPhase !== "error") return
    const started = Date.now()
    const id = setInterval(() => {
      if (shouldClearFeedback(downloadPhase, Date.now() - started)) setDownloadPhase("idle")
    }, 200)
    return () => clearInterval(id)
  }, [downloadPhase])

  useEffect(() => {
    if (!queueReady) return
    void savePlayQueue(snapshotQueue(queue))
  }, [queue, queueReady])

  const playablePaths = useMemo(() => {
    void tick
    return session?.cache.playablePaths() ?? new Set<string>()
  }, [session, tick])

  useEffect(() => {
    if (!session || !queueReady) return
    setQueue((current) => pruneQueue(current, (path) => playablePaths.has(path)))
  }, [session, tick, queueReady, playablePaths])

  useEffect(() => {
    void (async () => {
      let loaded
      try {
        const result = await readAppSettings()
        loaded = result.settings
        if (result.warning) setError(result.warning)
      } catch (cause) {
        setError(cause instanceof SettingsCorrupt || cause instanceof Error ? cause.message : String(cause))
        setQueueReady(true)
        return
      }
      setSettings(loaded)
      setInspectorOpen(loaded.inspectorOpen !== false)
      setSidebarWidth(resolveSidebarWidth(loaded.sidebarWidth))
      setInspectorWidth(resolveInspectorWidth(loaded.inspectorWidth))
      setQueue(restoreQueue((await loadPlayQueue()) ?? loaded.queue, () => true))
      player.setSpeed(clampSpeed(loaded.playbackSpeed))
      player.setVolume(loaded.muted ? 0 : clampVolume(loaded.volume))
      setQueueReady(true)
      if (loaded.vaultPath) {
        try {
          const opened = await openSession(loaded)
          setSession(opened)
          setSchema((await opened.schema()).fields)
          setStatus(`Vault · ${opened.settings.vaultPath}`)
          void opened
            .sync((progress) => {
              progressRef.current = progress
              setStatus(formatProgress("Syncing library", progress))
            })
            .then(() => {
              setTick((value) => value + 1)
              setStatus(`Vault · ${opened.settings.vaultPath}`)
            })
            .catch((cause) => {
              setError(recoverStatus(cause instanceof Error ? cause.message : String(cause)))
            })
        } catch (cause) {
          setError(recoverStatus(cause instanceof Error ? cause.message : String(cause)))
        }
      }
    })()
  }, [])

  const tracks = useMemo(() => {
    void tick
    if (!session || view === "settings") return []
    return session.tracks(view, { search: query, sortBy, sortDir })
  }, [session, view, query, sortBy, sortDir, tick])

  const selected = useMemo(() => {
    void tick
    if (!session || !selectedPath) return null
    return session.cache.byPath(selectedPath) ?? null
  }, [session, selectedPath, tick])

  const selectedTracks = useMemo(() => {
    void tick
    if (!session) return []
    return selection.paths
      .map((path) => session.cache.byPath(path))
      .filter((track): track is TrackRecord => Boolean(track))
  }, [session, selection.paths, tick])

  const tagsDirty = inspectorDraftDirty(selected, tags, fields, coverPath)

  const notify = (input: Parameters<typeof pushToast>[1]) => {
    setToasts((queue) => pushToast(queue, input))
  }

  const allTracks = useMemo(() => {
    void tick
    return session ? session.allTracks() : []
  }, [session, tick])

  useEffect(() => {
    if (!selected) {
      setTags(emptyTags)
      setFields({})
      return
    }
    setTags({
      title: selected.title ?? "",
      artist: selected.artist ?? "",
      albumArtist: selected.albumArtist ?? "",
      album: selected.album ?? "",
      date: selected.date ?? "",
      trackNumber: selected.trackNumber ?? "",
      genres: selected.genres ?? "",
      remixer: selected.remixer ?? "",
      label: selected.label ?? "",
    })
    setFields({ ...selected.fields })
  }, [selected?.path])

  useEffect(() => {
    setTrashAsk((pending) => (pending && pending.path !== selectedPath ? null : pending))
  }, [selectedPath])

  useEffect(() => {
    if (!session) {
      setReviews([])
      return
    }
    void session.nearMisses().then((items) => setReviews(pendingNearMisses(items)))
  }, [session, tick])

  useEffect(() => {
    if (!session) return
    let cancelled = false
    const id = setInterval(() => {
      if (cancelled || runningJob) return
      void session
        .refreshInbox()
        .then((report) => {
          if (cancelled) return
          const note = inboxRefreshNote(report)
          if (!note) return
          setTick((value) => value + 1)
          setStatus((current) => nextStatusAfterRefresh(current, note))
        })
        .catch(() => {
          if (cancelled) return
          setStatus((current) => (current === inboxRefreshFail() ? current : inboxRefreshFail()))
        })
    }, INBOX_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [session, runningJob])

  const counts = {
    inbox: session?.count("inbox") ?? 0,
    collection: session?.count("collection") ?? 0,
    dj: session?.count("dj") ?? 0,
    cold: session?.count("cold") ?? 0,
  }

  const act = async (label: string, run: (signal: AbortSignal) => Promise<string | void>) => {
    const controller = new AbortController()
    abortRef.current = controller
    progressRef.current = { done: 0, total: 0 }
    setRunningJob(label)
    setError(null)
    setStatus(label)
    try {
      const result = await run(controller.signal)
      setTick((value) => value + 1)
      setStatus(typeof result === "string" && result.trim() ? result : "Ready")
    } catch (cause) {
      if (isJobCancelled(cause)) {
        const note = formatCancelled(label.replace(/ing$/, ""), progressRef.current.done, progressRef.current.total)
        notify({ kind: "info", title: note })
        setStatus(note)
        setTick((value) => value + 1)
      } else {
        const message = recoverStatus(cause instanceof Error ? cause.message : String(cause))
        setError(message)
        // The status strip is one truncating line; the toast wraps, so the recovery step is always readable.
        notify({ kind: "error", title: `${label} failed`, detail: message })
        setStatus("Ready")
      }
    } finally {
      abortRef.current = null
      setRunningJob(null)
    }
  }

  const runOnPaths = async (
    label: string,
    paths: string[],
    each: (path: string) => Promise<string | void>,
    verb: string,
    undoable?: boolean,
  ) => {
    if (!session) return
    await act(label, async () => {
      let ok = 0
      let fail = 0
      let firstFailure: string | undefined
      const relocated: { path: string; room: Room }[] = []
      for (const path of paths) {
        const track = session.cache.byPath(path)
        const previousRoom = track?.room
        try {
          const dest = await each(path)
          ok += 1
          if (typeof dest === "string") {
            retargetPlayback(path, dest)
            setQueue((current) => retargetQueue(current, path, dest))
            if (undoable && previousRoom) relocated.push({ path: dest, room: previousRoom })
          }
        } catch (cause) {
          fail += 1
          firstFailure ??= bulkFailureDetail(track ?? null, path, cause)
        }
      }
      const title = summarizeBulk(verb, ok, fail)
      notify({
        // Any failure is an error toast: it stays, and it names the track and the way back.
        kind: fail ? "error" : "success",
        title,
        detail: firstFailure,
        action: relocated.length ? { label: "Undo", id: stashUndo({ kind: "relocate", items: relocated }) } : undefined,
      })
      return title
    })
  }

  const persistSettings = async (next: AppSettings) => {
    setSettings(next)
    await saveAppSettings(next)
  }

  const applyVolume = (volume: number, muted = false) => {
    const next = clampVolume(volume)
    player.setVolume(muted ? 0 : next)
    void persistSettings({ ...settings, volume: next, muted })
  }

  const toggleMute = () => applyVolume(clampVolume(settings.volume), !settings.muted)

  const isPlayable = (path: string) => playablePaths.has(path)

  const playableList = () => tracks.filter((track) => track.playable).map((track) => track.path)

  const applyStep = (step: QueueStep) => {
    let current = step
    for (let i = 0; i < 24; i += 1) {
      if (!current.play) {
        setQueue(current.queue)
        return
      }
      if (tryPlayPath(current.play)) {
        setQueue(current.queue)
        return
      }
      const failed = current.play
      current = advanceQueue(
        dropQueuePath(current.queue, failed),
        (path) => path !== failed && isPlayable(path),
      )
    }
    setQueue(current.queue)
  }

  const startFromList = (path: string) => {
    const next = playFromList(queue, path, playableList())
    if (tryPlayPath(path)) setQueue(next)
    else applyStep(advanceQueue(dropQueuePath(next, path), isPlayable))
  }

  const toggleOrStart = (path?: string | null) => {
    if (path && player.snapshot().path !== path) startFromList(path)
    else togglePlayback(path)
  }

  const setInspector = (open: boolean) => {
    setInspectorOpen(open)
    void persistSettings({ ...settings, inspectorOpen: open })
  }

  const persistWidths = (nextSidebar: number, nextInspector: number) => {
    void persistSettings({
      ...settingsRef.current,
      sidebarWidth: nextSidebar,
      inspectorWidth: nextInspector,
    })
  }

  const beginResize = (kind: "sidebar" | "inspector", x: number) => {
    resizeDrag.current = {
      kind,
      startX: x,
      startW: kind === "sidebar" ? Math.min(sidebarWidthRef.current, sidebarMax) : inspectorWidthRef.current,
    }
    setResizing(true)
  }

  const moveResize = (x: number) => {
    const drag = resizeDrag.current
    if (!drag) return
    const next = applyResize(
      drag.startW,
      x - drag.startX,
      drag.kind === "sidebar" ? SIDEBAR_MIN : INSPECTOR_MIN,
      drag.kind === "sidebar" ? sidebarMax : INSPECTOR_MAX,
      drag.kind === "inspector",
    )
    if (drag.kind === "sidebar") setSidebarWidth(next)
    else setInspectorWidth(next)
  }

  const endResize = () => {
    if (!resizeDrag.current) return
    resizeDrag.current = null
    setResizing(false)
    persistWidths(sidebarWidthRef.current, inspectorWidthRef.current)
  }

  /** Keyboard resize: one discrete step, persisted at once like a drag's mouse-up. */
  const stepResize = (kind: "sidebar" | "inspector", deltaX: number) => {
    const sidebar = kind === "sidebar" ? applyResize(Math.min(sidebarWidthRef.current, sidebarMax), deltaX, SIDEBAR_MIN, sidebarMax) : sidebarWidthRef.current
    const inspector =
      kind === "inspector" ? applyResize(inspectorWidthRef.current, deltaX, INSPECTOR_MIN, INSPECTOR_MAX, true) : inspectorWidthRef.current
    setSidebarWidth(sidebar)
    setInspectorWidth(inspector)
    persistWidths(sidebar, inspector)
  }

  /** A release outside the window never reaches us; the first move with no button held ends the drag there. */
  const dragScrub = (x: number, pressedButton: number | undefined) => {
    if (!scrubMove.current) return
    if (pressedButton == null) scrubEnd.current?.()
    else scrubMove.current(x)
  }

  const coverFor = (path: string | null | undefined) => {
    void coverTick
    const peek = path ? covers.peek(path) : undefined
    return typeof peek === "string" ? peek : null
  }

  const coverPending = (path: string | null | undefined) => {
    void coverTick
    return Boolean(path) && covers.peek(path ?? "") === undefined
  }

  const openVault = async (path: string, base: AppSettings = settings) => {
    await act("Opening vault", async (signal) => {
      const next = { ...base, vaultPath: path }
      await persistSettings(next)
      const opened = await openSession(next)
      setSession(opened)
      setSchema((await opened.schema()).fields)
      setView("inbox")
      await opened.sync((progress) => {
        progressRef.current = progress
        setStatus(formatProgress("Opening vault", progress))
      }, signal)
      return `Vault · ${opened.settings.vaultPath}`
    })
  }

  const WINDOW = 60
  const end = Math.min(tracks.length, listStart + WINDOW)
  const orderedPaths = useMemo(() => tracks.map((track) => track.path), [tracks])

  useEffect(() => {
    setSelection((current) => {
      const next = pruneSelection(orderedPaths, current)
      return sameSelection(current, next) ? current : next
    })
  }, [orderedPaths])

  useEffect(() => {
    const paths = tracks.slice(listStart, end).map((track) => track.path)
    if (selectedPath) paths.push(selectedPath)
    if (nowPlaying) paths.push(nowPlaying)
    covers.ensure(paths)
  }, [tracks, listStart, end, selectedPath, nowPlaying])

  const applySelection = (next: Selection) => {
    setSelection(next)
    setMenu(null)
    if (next.focus) {
      const index = orderedPaths.indexOf(next.focus)
      if (index >= 0) setListStart((start) => revealIndex(index, start, WINDOW))
    }
  }

  const guardThen = (nextPath: string | null, proceed: () => void) => {
    if (leavingDirtyTrack(tagsDirty, selectedPath, nextPath)) {
      afterDirty.current = proceed
      setDirtyAsk(requestDirtyConfirm(selectedPath!, trackTitle(selected!)))
      if (!inspectorOpen) setInspector(true)
      return
    }
    proceed()
  }

  const applySelectionGuarded = (next: Selection) => {
    guardThen(next.anchor, () => {
      setCoverPath("")
      setCoverHint(null)
      applySelection(next)
    })
  }

  const saveSelectedTags = async () => {
    if (!session || !selected) return
    const cover = coverPath.trim()
      ? { mime: coverMime(coverPath.trim()), bytes: await Bun.file(coverPath.trim()).bytes() }
      : undefined
    const dest = await session.saveMetadata(selected.path, {
      tags: { ...tags, hasCover: Boolean(selected.hasCover || cover) },
      fields,
      cover,
    })
    covers.evict(selected.path)
    if (dest !== selected.path) covers.evict(dest)
    retargetPlayback(selected.path, dest)
    setQueue((current) => retargetQueue(current, selected.path, dest))
    setCoverPath("")
    applySelection({
      anchor: dest,
      focus: dest,
      paths: selection.paths.map((path) => (path === selected.path ? dest : path)),
    })
    notify({ kind: "success", title: "Tags saved" })
  }

  const performTrash = async (paths: string[]) => {
    if (!session) return
    const lostCurrent = Boolean(queue.current && paths.includes(queue.current))
    await act("Moving to Trash", async () => {
      let ok = 0
      let fail = 0
      let firstFailure: string | undefined
      const restored: { original: string; trashed: string }[] = []
      let nextQueue = queue
      for (const path of paths) {
        try {
          const result = await session.deleteUnplayable(path, { confirmed: true })
          if (!result.trashed || !result.trashedPath) continue
          stopIfPlaying(path)
          nextQueue = dropQueuePath(nextQueue, path)
          restored.push({ original: path, trashed: result.trashedPath })
          ok += 1
        } catch (cause) {
          fail += 1
          firstFailure ??= bulkFailureDetail(session.cache.byPath(path) ?? null, path, cause)
        }
      }
      if (lostCurrent) applyStep(advanceQueue(nextQueue, isPlayable))
      else setQueue(nextQueue)
      applySelection(emptySelection())
      const title = summarizeBulk("Moved to Trash", ok, fail)
      notify({
        kind: fail ? "error" : "success",
        title,
        detail: firstFailure,
        action: restored.length ? { label: "Undo", id: stashUndo({ kind: "trash", items: restored }) } : undefined,
      })
      return title
    })
  }

  const performAction = async (id: TrackActionId, paths: string[]) => {
    if (!session) return
    const tracks = paths
      .map((path) => session.cache.byPath(path))
      .filter((track): track is TrackRecord => Boolean(track))
    if (id === "play") {
      const track = tracks[0]
      if (track?.playable) toggleOrStart(track.path)
      return
    }
    if (id === "play-next") {
      const paths = tracks.filter((track) => track.playable).map((track) => track.path)
      const next = queuePlayNext(queue, paths)
      setQueue(next)
      if (!queue.current && next.current) applyStep({ queue: next, play: next.current, ended: false })
      return
    }
    if (id === "add-queue") {
      setQueue(queueAdd(queue, tracks.filter((track) => track.playable).map((track) => track.path)))
      return
    }
    if (id === "reveal") {
      const path = tracks[0]?.path
      if (path) {
        const ok = await revealPath(path)
        notify(ok ? { kind: "info", title: "Revealed in Finder" } : { kind: "error", title: "Couldn’t reveal file. Open the folder in Finder." })
      }
      return
    }
    if (id === "copy-path") {
      const path = tracks[0]?.path
      if (path) {
        const ok = await copyText(path)
        notify(ok ? { kind: "success", title: "Path copied" } : { kind: "error", title: "Couldn’t copy path. Select the path in the inspector." })
      }
      return
    }
    if (id === "identify") {
      await runOnPaths("Identifying", paths, async (path) => {
        const result = await session.identifyPath(path)
        return "path" in result && result.path ? result.path : path
      }, "Identified")
      return
    }
    if (id === "process") {
      const eligible = tracks.filter((track) => track.playable && !track.processed && track.room === "inbox").map((track) => track.path)
      await runOnPaths("Marking processed", eligible, (path) => session.markProcessed(path), "Processed")
      if (eligible.length) setView("collection")
      return
    }
    if (id === "dj-on") {
      const eligible = tracks.filter((track) => track.processed && track.room !== "dj").map((track) => track.path)
      await runOnPaths("Moving DJ library", eligible, (path) => session.setDjLibrary(path, true), "Added to DJ", true)
      return
    }
    if (id === "dj-off") {
      const eligible = tracks.filter((track) => track.room === "dj").map((track) => track.path)
      await runOnPaths("Moving DJ library", eligible, (path) => session.setDjLibrary(path, false), "Removed from DJ", true)
      return
    }
    if (id === "cold") {
      const eligible = tracks.filter((track) => track.room !== "cold").map((track) => track.path)
      await runOnPaths("Moving to cold storage", eligible, (path) => session.moveToCold(path), "Moved to cold storage", true)
      return
    }
    if (id === "trash") {
      // The confirm lives in the inspector on the anchor track. Anchor it there and
      // make sure it is on screen, or a Trash from the menu, bar, or ⌘K looks dead.
      const anchor = selectedPath && paths.includes(selectedPath) ? selectedPath : paths[0]
      if (!anchor) return
      setTrashAsk({ ...requestTrashConfirmMany(paths), path: anchor })
      if (!inspectorOpen) setInspector(true)
    }
  }

  const undoToast = async (toast: Toast) => {
    if (!session || !toast.action) return
    const undo = undos.current.get(toast.action.id)
    if (!undo) return
    undos.current.delete(toast.action.id)
    if (undo.kind === "trash") {
      const items = undo.items
      await act("Restoring", async () => {
        for (const item of items) {
          const restored = await session.restoreFromTrash(item.original, item.trashed)
          retargetPlayback(item.original, restored.path)
          setQueue((current) => retargetQueue(current, item.original, restored.path))
        }
        notify({ kind: "success", title: items.length === 1 ? "Restored from Trash" : `Restored ${items.length} files` })
        return "Restored"
      })
      return
    }
    const items = undo.items
    await act("Undoing move", async () => {
      for (const item of items) {
        const dest = await session.relocateToRoom(item.path, item.room)
        retargetPlayback(item.path, dest)
        setQueue((current) => retargetQueue(current, item.path, dest))
      }
      notify({ kind: "success", title: "Move undone" })
      return "Undone"
    })
  }

  const startDownload = () => {
    if (!session) return
    setDownloadPhase(nextActionPhase(downloadPhase, "start"))
    void act("Downloading", async (signal) => {
      try {
        const result = await session.ingest(ingestUrl.trim(), signal)
        setIngestUrl("")
        setDownloadPhase(nextActionPhase("processing", "succeed"))
        notify({ kind: "success", title: formatIngestStatus(result) })
        return formatIngestStatus(result)
      } catch (cause) {
        setDownloadPhase(nextActionPhase("processing", isJobCancelled(cause) ? "cancel" : "fail"))
        throw cause
      }
    })
  }

  const runPalette = async (id: string) => {
    const rooms = {
      "go-inbox": "inbox",
      "go-collection": "collection",
      "go-dj": "dj",
      "go-cold": "cold",
      "go-settings": "settings",
    } as const
    if (id in rooms) {
      const next = rooms[id as keyof typeof rooms]
      const stays = next !== "settings" && selected?.room === next
      guardThen(stays ? selectedPath : null, () => {
        setView(next)
        setListStart(0)
        setSortOpen(false)
        clearSearch()
        setMenu(null)
      })
      return
    }
    if (id === "lib-rebuild" && session) {
      await act("Rebuilding index", async (signal) => {
        await session.rebuild((progress) => {
          progressRef.current = progress
          setStatus(formatProgress("Rebuilding", progress))
        }, signal)
        return "Index rebuilt"
      })
      return
    }
    if (id === "lib-identify" && session) {
      await act("Identifying inbox", async (signal) => {
        const report = await session.identifyInbox((progress) => {
          progressRef.current = progress
          setStatus(formatProgress("Identifying", progress))
        }, signal)
        return formatIdentifyStatus(report, session.tracks("inbox").length)
      })
      return
    }
    if (id === "lib-cancel") {
      abortRef.current?.abort()
      return
    }
    if (id === "play-toggle") {
      toggleOrStart(selected?.playable ? selected.path : nowPlaying)
      return
    }
    if (id === "toggle-inspector") {
      setInspector(!inspectorOpen)
      return
    }
    if (id === "toggle-now-playing") {
      setNowPlayingOpen((open) => !open)
      return
    }
    if (id === "queue-next") {
      applyStep(advanceQueue(queue, isPlayable, { manual: true }))
      return
    }
    if (id === "queue-prev") {
      applyStep(retreatQueue(queue, isPlayable, player.snapshot().positionSecs))
      return
    }
    if (id === "queue-shuffle") {
      setQueue(setShuffle(queue, !queue.shuffle))
      return
    }
    if (id === "queue-repeat") {
      setQueue(cycleRepeat(queue))
      return
    }
    if (id === "queue-clear") {
      setQueue(clearQueued(queue))
      return
    }
    const trackIds: Record<string, TrackActionId> = {
      "track-play": "play",
      "track-play-next": "play-next",
      "track-add-queue": "add-queue",
      "track-reveal": "reveal",
      "track-copy": "copy-path",
      "track-identify": "identify",
      "track-process": "process",
      "track-dj-on": "dj-on",
      "track-dj-off": "dj-off",
      "track-cold": "cold",
      "track-trash": "trash",
    }
    const action = trackIds[id]
    if (action) await performAction(action, selection.paths.length ? selection.paths : selectedPath ? [selectedPath] : [])
  }

  return (
    <div
      onMouseMove={(event) => {
        if (event.x == null) return
        if (resizeDrag.current) moveResize(event.x)
        else dragScrub(event.x, event.pressedButton)
      }}
      onMouseUp={() => {
        // Pointer vs keyboard focus is decided here and in onKeyDown. Not onMouseDown: a root
        // mouse-down handler in gpuix swallows presses meant for rows in the virtual list.
        setFocusModality("pointer")
        if (resizeDrag.current) endResize()
        else scrubEnd.current?.()
      }}
      onKeyDown={(event) => {
        if (isNavigationKey(event.key ?? event.keyChar ?? "", event.modifiers)) setFocusModality("keyboard")
        const command = interpretKey(event.key ?? event.keyChar ?? "", event.modifiers, {
          typing: typing > 0,
          chrome: chromeFocused,
        })
        if (!command) return
        if (command.type === "command-palette") {
          setMenu(null)
          setSortOpen(false)
          setPaletteOpen((open) => !open)
        } else if (command.type === "toggle-inspector") setInspector(!inspectorOpen)
        else if (command.type === "dismiss") {
          if (paletteOpen) setPaletteOpen(false)
          else if (nowPlayingOpen) setNowPlayingOpen(false)
          else if (menu) setMenu(null)
          else if (sortOpen) setSortOpen(false)
          else if (dirtyAsk) {
            setDirtyAsk(null)
            afterDirty.current = null
          } else if (trashAsk) setTrashAsk(null)
          else if (toasts.length) setToasts((queue) => queue.slice(0, -1))
        } else if (paletteOpen) {
          return
        } else if (menu || sortOpen) {
          // Space still play/pauses. Arrows / Home / End / Enter belong to the open menu.
          if (command.type === "play-pause" && !interpretMenuKey(event.key ?? event.keyChar ?? "")) {
            toggleOrStart(selected?.playable ? selected.path : nowPlaying)
          }
          return
        } else if (command.type === "play-pause") {
          toggleOrStart(selected?.playable ? selected.path : nowPlaying)
        } else if (command.type === "play-selected") {
          if (selected?.playable) toggleOrStart(selected.path)
        } else if (command.type === "queue-prev") {
          applyStep(retreatQueue(queue, isPlayable, player.snapshot().positionSecs))
        } else if (command.type === "queue-next") {
          applyStep(advanceQueue(queue, isPlayable, { manual: true }))
        } else if (command.type === "toggle-mute") {
          toggleMute()
        } else if (command.type === "seek") {
          const snap = player.snapshot()
          seekIfLoaded(seekTarget(snap.positionSecs, snap.durationSecs || 0, command.delta))
        } else if (command.type === "move") {
          applySelectionGuarded(moveSelect(orderedPaths, selection, command.delta, command.extend))
        } else if (command.type === "move-edge") {
          applySelectionGuarded(moveToEdge(orderedPaths, selection, command.edge, command.extend))
        } else if (command.type === "select-all") {
          applySelectionGuarded(selectAll(orderedPaths, selection))
        }
      }}
      style={{
        display: "flex",
        flexDirection: "row",
        height: "100%",
        position: "relative",
        backgroundColor: color.background,
        selectionColor: fill.selection,
      }}
      tabIndex={0}
      autoFocus
    >
      <VStack
        gap="sm"
        style={{
          width: sidebarShown,
          flexShrink: 0,
          height: "100%",
          minHeight: 0,
          backgroundColor: color.sidebar,
          paddingTop: TITLEBAR_CLEARANCE,
          paddingLeft: GAP.md,
          paddingRight: GAP.md,
        }}
      >
        <VStack gap="xs" style={{ paddingLeft: GAP.sm, paddingRight: GAP.sm, paddingBottom: GAP.sm }}>
          <Txt size="title" weight="bold">
            Muse
          </Txt>
          <Txt tone="muted" size="micro">
            Workshop before the booth · ⌘K
          </Txt>
        </VStack>
        <VStack gap="xs" role="navigation" aria-label="Library" style={scrollYGrow}>
          {VIEWS.map((entry) => (
            <SidebarRow
              key={entry.id}
              icon={entry.icon}
              label={entry.label}
              count={entry.id === "settings" ? undefined : counts[entry.id]}
              active={view === entry.id}
              onClick={() => {
                const stays = entry.id !== "settings" && selected?.room === entry.id
                guardThen(stays ? selectedPath : null, () => {
                  setView(entry.id)
                  setListStart(0)
                  setSortOpen(false)
                  clearSearch()
                  setMenu(null)
                })
              }}
            />
          ))}
        </VStack>
      </VStack>
      <Divider orientation="vertical" />
      <ResizeHandle
        label="Resize sidebar"
        onDragStart={(x) => beginResize("sidebar", x)}
        onStep={(deltaX) => stepResize("sidebar", deltaX)}
      />

      <div style={{ flexGrow: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        {!session ? (
          <SetupPane
            settings={settings}
            setSettings={setSettings}
            onOpen={openVault}
            busy={busy}
            error={error}
            onTyping={markTyping}
          />
        ) : view === "settings" ? (
          <SettingsPane
            settings={settings}
            session={session}
            schema={schema}
            newFieldKey={newFieldKey}
            newFieldLabel={newFieldLabel}
            setNewFieldKey={setNewFieldKey}
            setNewFieldLabel={setNewFieldLabel}
            onSavePaths={async (next) => {
              await openVault(next.vaultPath ?? session.settings.vaultPath, next)
            }}
            onAddField={() =>
              act("Saving field", async () => {
                const field = {
                  key: newFieldKey.trim(),
                  label: newFieldLabel.trim() || newFieldKey.trim(),
                  kind: "string" as const,
                }
                if (!field.key) return
                setSchema((await session.addField(field)).fields)
                setNewFieldKey("")
                setNewFieldLabel("")
              })
            }
            onRemoveField={(key) =>
              act("Removing field", async () => {
                setSchema((await session.removeField(key)).fields)
              })
            }
            busy={busy}
            onTyping={markTyping}
          />
        ) : (
          <div style={{ ...paneColumn, flexDirection: "row" }}>
            <div style={paneColumn}>
              <Container kind="pane" style={{ flexShrink: 0 }}>
                <HStack gap="md">
                  <InspectorToggle open={inspectorOpen} onToggle={() => setInspector(!inspectorOpen)} />
                  <Txt size="heading" weight="semibold" style={{ flexGrow: 1 }}>
                    {VIEWS.find((entry) => entry.id === view)?.label}
                  </Txt>
                  <SortMenu
                    sortBy={sortBy}
                    sortDir={sortDir}
                    open={sortOpen}
                    onOpenChange={setSortOpen}
                    onSortBy={(value) => {
                      setSortBy(value)
                      setListStart(0)
                    }}
                    onSortDir={(value) => {
                      setSortDir(value)
                      setListStart(0)
                    }}
                  />
                </HStack>
                <HStack gap="sm" align="end">
                  <SearchField
                    value={searchDraft}
                    placeholder="Title, artist, album"
                    onFocusChange={markTyping}
                    onChange={(value) => {
                      setSearchDraft(value)
                      applySearch(value)
                    }}
                  />
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      act("Rebuilding index", async (signal) => {
                        await session.rebuild((progress) => {
                          progressRef.current = progress
                          setStatus(formatProgress("Rebuilding", progress))
                        }, signal)
                        return "Index rebuilt"
                      })
                    }
                  >
                    Rebuild
                  </Button>
                  {view === "inbox" ? (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        act("Identifying inbox", async (signal) => {
                          const report = await session.identifyInbox((progress) => {
                            progressRef.current = progress
                            setStatus(formatProgress("Identifying", progress))
                          }, signal)
                          return formatIdentifyStatus(report, session.tracks("inbox").length)
                        })
                      }
                    >
                      Identify
                    </Button>
                  ) : null}
                </HStack>
                {view === "inbox" ? (
                  <HStack gap="sm" align="end">
                    <div style={{ flexGrow: 1 }}>
                      <TextField
                        label="Ingest URL"
                        value={ingestUrl}
                        placeholder="yt-dlp / SoundCloud URL"
                        onChange={setIngestUrl}
                        onSubmit={() => {
                          if (!busy && downloadPhase !== "processing" && ingestUrlLooksValid(ingestUrl)) startDownload()
                        }}
                        onFocusChange={markTyping}
                      />
                    </div>
                    {/* Identify is the room's one filled action; Download is secondary. */}
                    <Button
                      variant="outline"
                      disabled={busy || downloadPhase === "processing" || !ingestUrlLooksValid(ingestUrl)}
                      onClick={startDownload}
                    >
                      {actionLabel(downloadPhase)}
                    </Button>
                  </HStack>
                ) : null}
                {view === "inbox" && ingestUrl.trim() && !ingestUrlLooksValid(ingestUrl) ? (
                  <Txt tone="muted" size="caption">
                    {ingestUrlHint()}
                  </Txt>
                ) : view === "inbox" ? (
                  <Txt tone="muted" size="caption">
                    Files dropped in Finder show up here. Identify to resolve keepers. A download is not identity.
                  </Txt>
                ) : view === "collection" ? (
                  <Txt tone="muted" size="caption">
                    Processed keepers. Search and sort stay in this room.
                  </Txt>
                ) : view === "dj" ? (
                  <Txt tone="muted" size="caption">
                    Tracks in the DJ folder. Toggle lives on a processed track.
                  </Txt>
                ) : (
                  <Txt tone="muted" size="caption">
                    Same-format losers. They stay on disk.
                  </Txt>
                )}
              </Container>
              {view === "inbox" && reviews.length > 0 ? (
                <NearMissReview
                  items={reviews}
                  lookup={(path) => session.cache.byPath(path) ?? null}
                  busy={busy}
                  onDecide={(item, decision) =>
                    act("Updating review", async () => {
                      await session.resolveNearMiss(item.path, item.candidate, decision)
                      notify({
                        kind: "success",
                        title:
                          decision === "same"
                            ? "Marked as the same work"
                            : decision === "distinct"
                              ? "Kept both tracks"
                              : "Review dismissed",
                      })
                      return "Reviewed"
                    })
                  }
                />
              ) : null}
              <Divider />
              <HStack
                gap="md"
                style={{
                  height: measure.controlSm,
                  minHeight: measure.controlSm,
                  maxHeight: measure.controlSm,
                  paddingLeft: EDGE_INSET,
                  paddingRight: EDGE_INSET,
                  flexShrink: 0,
                }}
              >
                <div style={{ width: measure.thumb, flexShrink: 0 }} />
                <Txt tone="muted" size="micro" style={{ flexGrow: 1 }}>
                  Name
                </Txt>
                <Txt tone="muted" size="micro" style={{ width: measure.durationCol, flexShrink: 0 }}>
                  Time
                </Txt>
                <Txt tone="muted" size="micro" style={{ width: measure.badgeCol, flexShrink: 0 }}>
                  Quality
                </Txt>
              </HStack>
              <SelectionBar
                count={selection.paths.length}
                busy={busy}
                compact={mainWidth - (inspectorOpen ? inspectorWidth : 0) < SELECTION_BAR_FULL_MIN}
                onPlayNext={() => void performAction("play-next", selection.paths)}
                onAddQueue={() => void performAction("add-queue", selection.paths)}
                onMore={(event) => {
                  const anchor = selection.anchor ?? selection.paths[0]
                  if (anchor) setMenu({ path: anchor, x: event?.x ?? 0, y: event?.y ?? 0 })
                }}
                onTrash={() => void performAction("trash", selection.paths)}
                onClear={() => applySelectionGuarded(emptySelection())}
              />

              {tracks.length === 0 ? (
                query.trim() ? (
                  <EmptyState
                    title={searchEmptyTitle(query)}
                    detail={searchEmptyDetail()}
                    action={
                      <Button variant="outline" size="sm" onClick={clearSearch}>
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState title={roomEmptyTitle(view)} detail={roomEmptyDetail(view)} />
                )
              ) : (
                <virtual-list
                  {...a11y({ role: "listbox", "aria-label": "Tracks" })}
                  itemCount={tracks.length}
                  windowStart={listStart}
                  estimatedItemHeight={measure.row}
                  style={{ flexGrow: 1, minHeight: 0, width: "100%" }}
                  onVisibleRange={(event) =>
                    setListStart(Math.max(0, Math.floor(event.startIndex ?? 0) - WINDOW / 4))
                  }
                >
                  {tracks.slice(listStart, end).map((track, offset) => (
                    <TrackRow
                      key={track.path}
                      track={track}
                      index={listStart + offset}
                      selected={isSelected(selection, track.path)}
                      focused={track.path === selection.focus}
                      ring={keyboardNav && track.path === selection.focus}
                      playing={track.path === nowPlaying && isPlaying}
                      coverSrc={coverFor(track.path)}
                      coverLoading={coverPending(track.path)}
                      onSelect={(event) => {
                        setSortOpen(false)
                        applySelectionGuarded(
                          clickSelect(orderedPaths, selection, track.path, clickModsFromEvent(event)),
                        )
                      }}
                      onPlay={() => track.playable && toggleOrStart(track.path)}
                      onMenu={(x, y) => {
                        const next = isSelected(selection, track.path)
                          ? { ...selection, focus: track.path }
                          : clickSelect(orderedPaths, selection, track.path, { toggle: false, range: false })
                        applySelectionGuarded(next)
                        if (!leavingDirtyTrack(tagsDirty, selectedPath, next.anchor)) {
                          setMenu({ path: track.path, x, y })
                        }
                      }}
                    />
                  ))}
                </virtual-list>
              )}
            </div>

            {inspectorOpen ? (
              <ResizeHandle
                label="Resize inspector"
                onDragStart={(x) => beginResize("inspector", x)}
                onStep={(deltaX) => stepResize("inspector", deltaX)}
              />
            ) : null}
            <Inspector
              open={inspectorOpen}
              width={inspectorWidth}
              selected={selected}
              tags={tags}
              setTags={setTags}
              fields={fields}
              setFields={setFields}
              schema={schema}
              onTyping={markTyping}
              coverSrc={coverFor(selectedPath)}
              coverLoading={coverPending(selectedPath)}
              coverPath={coverPath}
              setCoverPath={setCoverPath}
              busy={busy}
              playing={selected?.path === nowPlaying && isPlaying}
              onPlay={() => selected?.playable && toggleOrStart(selected.path)}
              coverHint={coverHint}
              dirtyAsk={dirtyAsk}
              onBrowseCover={async () => {
                const path = await pickCoverFile("Choose cover art")
                if (path && isCoverFile(path)) {
                  setCoverPath(path)
                  setCoverHint(null)
                } else setCoverHint(coverPickHint())
              }}
              onDropCover={(path) => {
                if (isCoverFile(path)) {
                  setCoverPath(path)
                  setCoverHint(null)
                } else setCoverHint("Drop a JPEG, PNG, GIF, or WebP file.")
              }}
              onSave={() => selected && act("Writing tags", () => saveSelectedTags())}
              onProcessed={() => selected && void performAction("process", [selected.path])}
              onDj={(on) => selected && void performAction(on ? "dj-on" : "dj-off", [selected.path])}
              trashAsk={trashAsk}
              onAskTrash={() => {
                if (selected) setTrashAsk(requestTrashConfirm(selected.path))
              }}
              onCancelTrash={() => setTrashAsk(null)}
              onConfirmTrash={() => {
                const decision = decideTrash(trashAsk, "confirm")
                setTrashAsk(null)
                if (!decision.confirmed || !decision.paths.length) return
                void performTrash(decision.paths)
              }}
              onDirtySave={() => {
                setDirtyAsk(null)
                void act("Writing tags", async () => {
                  await saveSelectedTags()
                  afterDirty.current?.()
                  afterDirty.current = null
                })
              }}
              onDirtyDiscard={() => {
                setDirtyAsk(null)
                setCoverPath("")
                afterDirty.current?.()
                afterDirty.current = null
              }}
              onDirtyStay={() => {
                setDirtyAsk(null)
                afterDirty.current = null
              }}
            />
          </div>
        )}

        {session ? (
          <PlayerBar
            cardMaxHeight={
              windowHeight > 0 ? windowHeight - TITLEBAR_CLEARANCE - measure.player - measure.status - GAP.lg : undefined
            }
            tracks={allTracks}
            coverSrc={coverFor(nowPlaying)}
            coverLoading={coverPending(nowPlaying)}
            expanded={nowPlayingOpen}
            upcoming={upcoming(queue)}
            shuffle={queue.shuffle}
            repeat={queue.repeat}
            inspectorOpen={inspectorOpen}
            onToggleExpand={() => setNowPlayingOpen((open) => !open)}
            onToggleInspector={() => setInspector(!inspectorOpen)}
            onReveal={() => {
              if (!nowPlaying) return
              void revealPath(nowPlaying).then((ok) =>
                notify(
                  ok
                    ? { kind: "info", title: "Revealed in Finder" }
                    : { kind: "error", title: "Couldn’t reveal file. Open the folder in Finder." },
                ),
              )
            }}
            onStart={
              selected?.playable
                ? () => toggleOrStart(selected.path)
                : queue.current
                  ? () => applyStep({ queue, play: queue.current, ended: false })
                  : upcoming(queue).length
                    ? () => applyStep(advanceQueue(queue, isPlayable))
                    : undefined
            }
            onPrev={() => applyStep(retreatQueue(queue, isPlayable, player.snapshot().positionSecs))}
            onNext={() => applyStep(advanceQueue(queue, isPlayable, { manual: true }))}
            onShuffle={() => setQueue(setShuffle(queue, !queue.shuffle))}
            onRepeat={() => setQueue(cycleRepeat(queue))}
            onQueueMove={(index, delta) => setQueue(moveQueued(queue, index, delta))}
            onQueueRemove={(index) => setQueue(removeQueued(queue, index))}
            onQueueClear={() => setQueue(clearQueued(queue))}
            onQueueJump={(index) => applyStep(jumpQueued(queue, index))}
            onPlayingPath={(path, playing) => {
              setNowPlaying(path)
              setIsPlaying(playing)
            }}
            onTrackEnded={() => applyStep(advanceQueue(queue, isPlayable))}
            onScrubDrag={(move, finish) => {
              scrubMove.current = move
              scrubEnd.current = finish
              setScrubbing(Boolean(move))
            }}
            speed={clampSpeed(settings.playbackSpeed)}
            onSpeedChange={(next) => void persistSettings({ ...settings, playbackSpeed: next })}
            muted={Boolean(settings.muted)}
            onMute={toggleMute}
            onVolumeChange={(volume) => applyVolume(volume)}
          />
        ) : null}

        <Divider />
        <HStack
          gap="sm"
          role="status"
          aria-label={statusAnnounce(error, statusFromToasts(toasts), status)}
          style={{
            height: measure.status,
            minHeight: measure.status,
            paddingLeft: EDGE_INSET,
            paddingRight: EDGE_INSET,
          }}
        >
          {/* Busy reads from the progress bar and Cancel, not a pulse: nothing here moves on its own. */}
          <Txt tone={error ? "foreground" : "muted"} size="caption" truncate style={{ flexGrow: 1, minWidth: 0 }}>
            {statusAnnounce(error, statusFromToasts(toasts), status)}
          </Txt>
          {busy ? <ProgressBar done={progressRef.current.done} total={progressRef.current.total} /> : null}
          {busy ? (
            <Button size="sm" variant="ghost" onClick={() => abortRef.current?.abort()}>
              Cancel
            </Button>
          ) : null}
          {error ? (
            <Button size="sm" variant="ghost" onClick={() => setError(null)}>
              Dismiss
            </Button>
          ) : null}
        </HStack>
      </div>
      <Toaster toasts={toasts} onChange={setToasts} onAction={(toast) => void undoToast(toast)} />
      {paletteOpen ? (
        <CommandPalette
          commands={buildPaletteCommands({
            hasSession: Boolean(session),
            busy,
            inspectorOpen,
            playing: isPlaying,
            shuffle: queue.shuffle,
            inboxCount: counts.inbox,
            selectedCount: selection.paths.length,
            selectedPlayable: Boolean(selected?.playable),
            canQueue: selectedTracks.some((track) => track.playable),
            canProcess: selectedTracks.some((track) => track.playable && !track.processed && track.room === "inbox"),
            canDjOn: selectedTracks.some((track) => track.processed && track.room !== "dj"),
            canDjOff: selectedTracks.some((track) => track.room === "dj"),
            canCold: selectedTracks.some((track) => track.room !== "cold"),
          })}
          onTyping={markTyping}
          onClose={() => setPaletteOpen(false)}
          onRun={(id) => void runPalette(id)}
        />
      ) : null}
      {menu ? (
        <anchored
          position={menu.x > 8 ? { x: menu.x, y: menu.y } : { x: 0, y: TITLEBAR_CLEARANCE + 120 }}
          anchor="topLeft"
          fit="switch"
          snapMargin={GAP.sm}
        >
          <ActionMenu
            items={actionsForTracks(selectedTracks.length ? selectedTracks : selected ? [selected] : [])}
            onPick={(id) => void performAction(id as TrackActionId, selection.paths.length ? selection.paths : [menu.path])}
            onClose={() => setMenu(null)}
          />
        </anchored>
      ) : null}
      {scrubbing || resizing ? (
        <div
          testId="seek-capture"
          style={{
            ...capturePointer,
            position: "absolute",
            left: 0,
            top: 0,
            width: "100%",
            height: "100%",
            cursor: "default",
          }}
          onMouseMove={(event) => {
            if (event.x == null) return
            if (resizeDrag.current) moveResize(event.x)
            else dragScrub(event.x, event.pressedButton)
          }}
          onMouseUp={() => {
            if (resizeDrag.current) endResize()
            else scrubEnd.current?.()
          }}
        />
      ) : null}
    </div>
  )
}

function TrackRow({
  track,
  index,
  selected,
  focused,
  ring,
  playing,
  coverSrc,
  coverLoading,
  onSelect,
  onPlay,
  onMenu,
}: {
  track: TrackRecord
  index: number
  selected: boolean
  focused: boolean
  /** Keyboard cursor ring; a clicked row shows only its fill. */
  ring: boolean
  playing: boolean
  coverSrc: string | null
  coverLoading?: boolean
  onSelect: (event: { modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean }; clickCount?: number }) => void
  onPlay: () => void
  onMenu: (x: number, y: number) => void
}) {
  void index
  const title = trackTitle(track)
  const artist = trackArtistLine(track)
  const quality = formatQualityBadge(track)
  return (
    <ListRow
      selected={selected}
      focused={focused}
      ring={ring}
      label={trackRowLabel(title, artist, formatDuration(track.durationSecs), track.playable)}
      onClick={(event) => {
        onSelect(event)
        if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
      }}
      onAuxClick={(event) => {
        if (event.isRightClick) {
          onSelect({ modifiers: undefined, clickCount: 1 })
          onMenu(event.x ?? 0, event.y ?? 0)
        }
      }}
    >
      <div
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.row,
          paddingLeft: GAP.md,
          paddingRight: GAP.lg,
          ...stackStyle({ direction: "row", gap: "md", align: "center" }),
        }}
      >
        <div
          testId={playing ? "Pause" : "Play"}
          onClick={(event) => {
            onSelect({ clickCount: 1 })
            // One click plays; the second click of a double-click is the same gesture.
            if (track.playable && (event.clickCount ?? 1) === 1) onPlay()
          }}
          style={{
            ...hitBox,
            width: measure.thumb,
            height: measure.thumb,
            flexShrink: 0,
            cursor: "default",
          }}
        >
          <CoverArt src={coverSrc} loading={coverLoading} size={measure.thumb} />
        </div>
        <div
          style={{
            flexGrow: 1,
            minWidth: 0,
            height: measure.controlSm,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: stroke.hairline,
          }}
        >
          <HStack gap="xs" style={{ minWidth: 0 }}>
            {/* Shape, not hue: the playing row must read without color. */}
            {playing ? <Icon name="volume" color={color.foreground} size={12} /> : null}
            <Txt tone="foreground" size="body" weight="medium" truncate>
              {title}
            </Txt>
          </HStack>
          {(() => {
            const meta = [artist || null, track.playable ? null : "Unplayable"].filter(Boolean).join(" · ")
            return meta ? (
              <Txt tone="muted" size="micro" truncate>
                {meta}
              </Txt>
            ) : null
          })()}
        </div>
        <Txt tone="muted" size="micro" mono style={{ width: measure.durationCol, flexShrink: 0 }}>
          {formatDuration(track.durationSecs)}
        </Txt>
        <QualityBadge label={quality} />
      </div>
      {selected || focused ? (
        <IconButton
          name="more"
          size="sm"
          label="Track actions"
          onClick={(event) => onMenu(event?.x ?? 0, event?.y ?? 0)}
        />
      ) : (
        <div style={{ width: measure.iconSm, height: measure.iconSm, flexShrink: 0 }} />
      )}
    </ListRow>
  )
}

function InspectorToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <IconButton
      name="panel"
      label={inspectorShortcutLabel(open)}
      tone={open ? "active" : "ghost"}
      expanded={open}
      selected={open}
      onClick={onToggle}
    />
  )
}

function Inspector({
  open,
  width,
  selected,
  tags,
  setTags,
  fields,
  setFields,
  schema,
  coverSrc,
  coverLoading,
  coverPath,
  setCoverPath,
  busy,
  playing,
  onPlay,
  onSave,
  onProcessed,
  onDj,
  trashAsk,
  onAskTrash,
  onCancelTrash,
  onConfirmTrash,
  onTyping,
  coverHint,
  dirtyAsk,
  onBrowseCover,
  onDropCover,
  onDirtySave,
  onDirtyDiscard,
  onDirtyStay,
}: {
  open: boolean
  width: number
  selected: TrackRecord | null
  tags: typeof emptyTags
  setTags: (tags: typeof emptyTags) => void
  fields: Record<string, string>
  setFields: (fields: Record<string, string>) => void
  schema: SchemaField[]
  onTyping: (focused: boolean) => void
  coverSrc: string | null
  coverLoading?: boolean
  coverPath: string
  setCoverPath: (value: string) => void
  coverHint: string | null
  busy: boolean
  playing: boolean
  onPlay: () => void
  onSave: () => void
  onProcessed: () => void
  onDj: (on: boolean) => void
  trashAsk: PendingTrash | null
  onAskTrash: () => void
  onCancelTrash: () => void
  onConfirmTrash: () => void
  dirtyAsk: PendingDirty | null
  onBrowseCover: () => void
  onDropCover: (path: string) => void
  onDirtySave: () => void
  onDirtyDiscard: () => void
  onDirtyStay: () => void
}) {
  if (!open) return null

  const source = selected ? formatSource(selected.source) : ""
  const quality = selected ? formatQualityBadge(selected) : ""
  const tagsDirty = inspectorDraftDirty(selected, tags, fields, coverPath)

  return (
    <Container
      kind="compact"
      titlebar
      style={{
        width,
        flexShrink: 0,
        height: "100%",
        borderWidth: stroke.hairline,
        borderColor: color.sidebarBorder,
        paddingBottom: GAP.lg,
        ...scrollY,
      }}
    >
      {!selected ? (
        <EmptyState title="No track selected" detail="Click a row, or use the arrows. Inspector follows the last click." />
      ) : (
        <>
          {dirtyAsk ? (
            <SectionCard
              compact
              title={dirtyConfirmTitle(dirtyAsk.title)}
              description={dirtyConfirmDetail()}
              actions={
                <>
                  <Button size="sm" variant="ghost" onClick={onDirtyStay}>
                    Keep editing
                  </Button>
                  <Button size="sm" variant="outline" onClick={onDirtyDiscard}>
                    Discard
                  </Button>
                  <Button size="sm" onClick={onDirtySave}>
                    Save tags
                  </Button>
                </>
              }
            />
          ) : null}
          <VStack gap="sm" style={{ paddingTop: GAP.xs }}>
            <div
              testId="cover-drop"
              onClick={onBrowseCover}
              style={hitBox}
              onAuxClick={(event) => {
                const path =
                  (event as { paths?: string[] }).paths?.[0] ??
                  (event as { files?: string[] }).files?.[0] ??
                  ""
                if (path) onDropCover(path)
              }}
            >
              <CoverArt src={coverPath.trim() || coverSrc} loading={!coverPath.trim() && coverLoading} size={measure.cover} radius={radius.lg} />
            </div>
            <Txt size="title" weight="semibold" truncate>
              {trackTitle(selected)}
            </Txt>
            {trackArtistLine(selected) ? (
              <Txt tone="muted" size="caption" truncate>
                {trackArtistLine(selected)}
              </Txt>
            ) : null}
            <HStack gap="sm">
              {source ? (
                <Txt tone="muted" size="micro">
                  {source}
                </Txt>
              ) : null}
              {selected.format ? (
                <Txt tone="muted" size="micro">
                  {selected.format.toUpperCase()}
                </Txt>
              ) : null}
              <QualityBadge label={quality} />
            </HStack>
          </VStack>
          <SectionCard
            compact
            title="Tags"
            description="Written back to the file. Identity stays in this vault."
            actions={
              <>
                {tagsDirty ? (
                  <Txt tone="muted" size="micro">
                    Unsaved
                  </Txt>
                ) : null}
                <Button testId="save-tags" disabled={busy} onClick={onSave}>
                  Save tags
                </Button>
              </>
            }
          >
            {(
              [
                ["title", "Title"],
                ["artist", "Artist"],
                ["albumArtist", "Album artist"],
                ["album", "Album"],
                ["date", "Date"],
                ["trackNumber", "Track number"],
                ["genres", "Genres"],
                ["remixer", "Remixer"],
                ["label", "Label"],
              ] as const
            ).map(([key, label]) => (
              <TextField
                key={key}
                label={label}
                value={tags[key]}
                onChange={(value) => setTags({ ...tags, [key]: value })}
                onFocusChange={onTyping}
              />
            ))}
            {schema.map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                value={fields[field.key] ?? ""}
                onChange={(value) => setFields({ ...fields, [field.key]: value })}
                onFocusChange={onTyping}
              />
            ))}
            <HStack gap="sm" align="end">
              <div style={{ flexGrow: 1 }}>
                <TextField
                  label="Cover file"
                  value={coverPath}
                  onChange={setCoverPath}
                  placeholder="/path/to/art.jpg"
                  onFocusChange={onTyping}
                />
              </div>
              <Button variant="outline" disabled={busy} onClick={onBrowseCover}>
                Browse
              </Button>
            </HStack>
            {coverHint ? (
              <Txt tone="muted" size="caption">
                {coverHint}
              </Txt>
            ) : (
              <Txt tone="muted" size="caption">
                Browse or type a path. Drop an image onto the cover.
              </Txt>
            )}
          </SectionCard>
          <SectionCard compact title="Playback" description="Play this file or move it to the next room.">
            <HStack gap="sm">
              <Button grow disabled={!selected.playable} variant="outline" onClick={onPlay}>
                {playing ? "Pause" : "Play"}
              </Button>
              {!selected.processed ? (
                <Button grow variant="outline" disabled={busy || !selected.playable} onClick={onProcessed}>
                  Mark processed
                </Button>
              ) : null}
            </HStack>
            {selected.processed ? (
              <Toggle on={selected.room === "dj"} disabled={busy} label="DJ library" onChange={onDj} />
            ) : null}
          </SectionCard>
          <SectionCard
            compact
            title={
              trashAsk?.path === selected.path
                ? bulkTrashTitle(trashAsk.paths.length, selected.path.split("/").at(-1))
                : "Move to Trash"
            }
            description={
              trashAsk?.path === selected.path
                ? bulkTrashDetail(trashAsk.paths.length)
                : "For a file you judge unplayable. It goes to the Trash after you confirm — Muse never deletes it permanently."
            }
            actions={
              trashAsk?.path === selected.path ? (
                <>
                  <Button variant="outline" disabled={busy} onClick={onCancelTrash}>
                    {trashAsk.paths.length === 1 ? "Keep file" : "Keep files"}
                  </Button>
                  <Button variant="destructive" disabled={busy} onClick={onConfirmTrash}>
                    Move to Trash
                  </Button>
                </>
              ) : (
                <Button variant="destructive" disabled={busy} onClick={onAskTrash}>
                  Move to Trash…
                </Button>
              )
            }
          />
          <Txt tone="secondary" size="micro" mono>
            Identity · {selected.identity.slice(0, 16)}
          </Txt>
        </>
      )}
    </Container>
  )
}

function SetupPane({
  settings,
  setSettings,
  onOpen,
  busy,
  error,
  onTyping,
}: {
  settings: AppSettings
  setSettings: (settings: AppSettings) => void
  onOpen: (path: string) => Promise<void>
  busy: boolean
  error: string | null
  onTyping: (focused: boolean) => void
}) {
  const [pickHint, setPickHint] = useState<string | null>(null)
  return (
    <Page maxWidth={560}>
      <Txt size="display" weight="bold">
        Choose a vault
      </Txt>
      {error ? (
        <Txt tone="text" size="body">
          {error}
        </Txt>
      ) : null}
      <SectionCard
        title="Vault"
        description="Inbox, collection, and cold storage live here. The DJ library folder can sit anywhere. Browse, then Open vault."
        actions={
          <>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                const path = await pickFolder("Choose Muse vault")
                if (path) {
                  setPickHint(null)
                  setSettings({ ...settings, vaultPath: path.replace(/\/$/, "") })
                } else setPickHint(folderPickHint())
              }}
            >
              Browse
            </Button>
            <Button
              disabled={busy || !settings.vaultPath?.trim()}
              onClick={() => settings.vaultPath && onOpen(settings.vaultPath.trim())}
            >
              Open vault
            </Button>
          </>
        }
      >
        <TextField
          label="Vault folder"
          value={settings.vaultPath ?? ""}
          placeholder="/Users/you/Music/Muse"
          onChange={(vaultPath) => setSettings({ ...settings, vaultPath })}
          onSubmit={() => {
            if (!busy && settings.vaultPath?.trim()) void onOpen(settings.vaultPath.trim())
          }}
          onFocusChange={onTyping}
        />
        {pickHint ? (
          <Txt tone="muted" size="caption">
            {pickHint}
          </Txt>
        ) : null}
      </SectionCard>
    </Page>
  )
}

function SettingsPane({
  settings,
  session,
  schema,
  newFieldKey,
  newFieldLabel,
  setNewFieldKey,
  setNewFieldLabel,
  onSavePaths,
  onAddField,
  onRemoveField,
  busy,
  onTyping,
}: {
  settings: AppSettings
  session: MuseSession
  schema: SchemaField[]
  newFieldKey: string
  newFieldLabel: string
  setNewFieldKey: (value: string) => void
  setNewFieldLabel: (value: string) => void
  onSavePaths: (settings: AppSettings) => void
  onAddField: () => void
  onRemoveField: (key: string) => void
  busy: boolean
  onTyping: (focused: boolean) => void
}) {
  const [draft, setDraft] = useState(settings)
  const [pickHint, setPickHint] = useState<string | null>(null)
  const [removeAsk, setRemoveAsk] = useState<string | null>(null)
  const [tab, setTab] = useState<"folders" | "fields">("folders")
  const browse = async (prompt: string, apply: (path: string) => void) => {
    const path = await pickFolder(prompt)
    if (path) {
      setPickHint(null)
      apply(path.replace(/\/$/, ""))
    } else setPickHint(folderPickHint())
  }
  return (
    <Page>
      <Txt size="heading" weight="semibold">
        Settings
      </Txt>
      <Segmented
        value={tab}
        options={[
          { id: "folders", label: "Folders" },
          { id: "fields", label: "Metadata" },
        ]}
        onChange={setTab}
      />
      {tab === "folders" ? (
      <SectionCard
        title="Folders"
        description="The DJ library can sit anywhere. Custom metadata stays in this vault under .muse/, keyed by identity."
        actions={
          <Button disabled={busy} onClick={() => onSavePaths(draft)}>
            Save paths
          </Button>
        }
      >
        <TextField
          label="Vault"
          value={draft.vaultPath ?? session.settings.vaultPath}
          onChange={(vaultPath) => setDraft({ ...draft, vaultPath })}
          onFocusChange={onTyping}
        />
        <TextField
          label="Collection path"
          value={draft.collectionPath ?? session.settings.collectionPath}
          onChange={(collectionPath) => setDraft({ ...draft, collectionPath })}
          onFocusChange={onTyping}
        />
        <HStack justify="end">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => browse("Choose collection folder", (collectionPath) => setDraft({ ...draft, collectionPath }))}
          >
            Browse collection
          </Button>
        </HStack>
        <TextField
          label="DJ library path"
          value={draft.djLibraryPath ?? session.settings.djLibraryPath ?? ""}
          placeholder="Any folder, inside or outside the vault"
          onChange={(djLibraryPath) => setDraft({ ...draft, djLibraryPath })}
          onFocusChange={onTyping}
        />
        <HStack justify="end">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => browse("Choose DJ library folder", (djLibraryPath) => setDraft({ ...draft, djLibraryPath }))}
          >
            Browse DJ folder
          </Button>
        </HStack>
        <TextField
          label="Filename pattern"
          value={draft.filenamePattern ?? session.settings.filenamePattern}
          onChange={(filenamePattern) => setDraft({ ...draft, filenamePattern })}
          onFocusChange={onTyping}
        />
        {pickHint ? (
          <Txt tone="muted" size="caption">
            {pickHint}
          </Txt>
        ) : null}
      </SectionCard>
      ) : (
      <SectionCard
        title="Metadata system"
        description="Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs."
        actions={
          <Button disabled={busy || !newFieldKey.trim()} onClick={onAddField}>
            Add field
          </Button>
        }
      >
        {schema.length === 0 ? (
          <Txt tone="muted" size="body">
            No custom fields yet. Add a key and label below, then Add field.
          </Txt>
        ) : (
          schema.map((field) => (
            <div
              key={field.key}
              style={{ ...stackStyle({ direction: "row", gap: "sm", align: "center" }) }}
            >
              <Txt size="body" style={{ flexGrow: 1 }}>
                {field.label} ({field.key})
              </Txt>
              {removeAsk === field.key ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setRemoveAsk(null)}>
                    Keep field
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setRemoveAsk(null)
                      onRemoveField(field.key)
                    }}
                  >
                    Remove field
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setRemoveAsk(field.key)}>
                  Remove…
                </Button>
              )}
            </div>
          ))
        )}
        <TextField
          label="Field key"
          value={newFieldKey}
          onChange={setNewFieldKey}
          onSubmit={() => !busy && newFieldKey.trim() && onAddField()}
          onFocusChange={onTyping}
        />
        <TextField
          label="Field label"
          value={newFieldLabel}
          onChange={setNewFieldLabel}
          onSubmit={() => !busy && newFieldKey.trim() && onAddField()}
          onFocusChange={onTyping}
        />
      </SectionCard>
      )}
    </Page>
  )
}

function NearMissReview({
  items,
  lookup,
  busy,
  onDecide,
}: {
  items: NearMissRecord[]
  lookup: (path: string) => TrackRecord | null
  busy: boolean
  onDecide: (item: NearMissRecord, decision: NearMissDecision) => void
}) {
  const item = items[0]
  if (!item) return null
  const incoming = lookup(item.path)
  const candidate = lookup(item.candidate)
  const left = incoming ? trackTitle(incoming) : item.path.split("/").at(-1)
  const right = candidate ? trackTitle(candidate) : item.candidate.split("/").at(-1)
  const pct = Math.round(item.similarity * 100)
  return (
    <div style={{ paddingLeft: GAP.xl, paddingRight: GAP.xl, paddingBottom: GAP.md, flexShrink: 0 }}>
      <SectionCard
        compact
        title="Review possible match"
        description={`${left} and ${right} sound ${pct}% alike. ${item.reason} Same work runs keeper rules. Keep both leaves two identities. Dismiss hides this pair.`}
        actions={
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide(item, "same")}>
              Same work
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide(item, "distinct")}>
              Keep both
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(item, "dismiss")}>
              Dismiss
            </Button>
          </>
        }
      >
        {items.length > 1 ? (
          <Txt tone="muted" size="caption">
            {items.length} to review
          </Txt>
        ) : null}
      </SectionCard>
    </div>
  )
}
