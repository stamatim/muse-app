import { useWindowSize } from "@gpuix/react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  formatBpm,
  formatIdentifyStatus,
  formatIngestStatus,
  formatKey,
  isJobCancelled,
  resolveKeyNotation,
  trackTitle,
  type NearMissDecision,
  type NearMissRecord,
  type Room,
  type TrackSort,
} from "@muse/domain"

import { interpretKey, seekTarget } from "./app-keys.ts"
import { isNavigationKey, setFocusModality, useChromeFocused, useKeyboardModality } from "./chrome-focus.ts"
import { Divider } from "./components/ui/divider.tsx"
import { covers } from "./cover-cache.ts"
import { leavingDirtyTrack, requestDirtyConfirm, type PendingDirty } from "./dirty-guard.ts"
import { coverMime, coverPickHint, isCoverFile, pickCoverFile } from "./file-picker.ts"
import { copyText, revealPath } from "./host-actions.ts"
import {
  emptySelection,
  moveSelect,
  moveToEdge,
  pruneSelection,
  revealIndex,
  sameSelection,
  selectAll,
  type Selection,
} from "./list-selection.ts"
import {
  advanceQueue,
  clearQueued,
  cycleRepeat,
  dropQueuePath,
  jumpQueued,
  moveQueued,
  queueAdd,
  queuePlayNext,
  removeQueued,
  retargetQueue,
  retreatQueue,
  setShuffle,
  upcoming,
} from "./play-queue.ts"
import { clampSpeed } from "./playback-speed.ts"
import { PlayerBar } from "./player-bar.tsx"
import { PLAYER_MIN } from "./player-chrome.ts"
import { player, retargetPlayback, seekIfLoaded, stopIfPlaying } from "./player-runtime.ts"
import { formatProgress } from "./job-status.ts"
import { SIDEBAR_EDGE, SIDEBAR_MAX, SIDEBAR_MIN } from "./pane-resize.ts"
import { nextActionPhase } from "./action-state.ts"
import { bulkFailureDetail, summarizeBulk, type TrackActionId } from "./track-actions.ts"
import { decideTrash, requestTrashConfirm, requestTrashConfirmMany, type PendingTrash } from "./trash-confirm.ts"
import { GAP } from "./layout.ts"
import { measure, TITLEBAR_CLEARANCE } from "./theme.ts"
import { resolveAppCommand } from "./library/app-key-dispatch.ts"
import { AppShell, PointerCapture } from "./library/app-shell.tsx"
import { LibraryRoom } from "./library/library-room.tsx"
import { LibraryOverlays } from "./library/overlays.tsx"
import { paletteRoom, paletteTrackAction } from "./library/palette.ts"
import { nearMissToastTitle } from "./library/room-caption.ts"
import { SettingsPane } from "./library/settings-pane.tsx"
import { SetupPane } from "./library/setup-pane.tsx"
import { StatusBar } from "./library/status-bar.tsx"
import { menuAfterSelect, SELECTION_BAR_FULL_MIN } from "./library/track-list.tsx"
import { LIST_WINDOW, listStartForQueryChange, listTracks, tracksByPaths, windowEnd } from "./library/track-query.ts"
import type { View } from "./library/types.ts"
import { useAppBootstrap } from "./library/use-app-bootstrap.ts"
import { useCovers } from "./library/use-covers.ts"
import { useDownloadPhase } from "./library/use-download-phase.ts"
import { useInspectorDraft } from "./library/use-inspector-draft.ts"
import { useLibraryJobs } from "./library/use-library-jobs.ts"
import { useLibrarySession } from "./library/use-library-session.ts"
import { usePaneLayout } from "./library/use-pane-layout.ts"
import { usePlayback } from "./library/use-playback.ts"
import { useLibrarySearch } from "./library/use-search.ts"
import { useToasts } from "./library/use-toasts.ts"
import { useTypingGate } from "./library/use-typing.ts"

export function MuseApp() {
  const { notify, toasts, setToasts, undos, stashUndo } = useToasts()
  const jobs = useLibraryJobs(notify)
  const library = useLibrarySession({
    runningJob: jobs.runningJob,
    tick: jobs.tick,
    progressRef: jobs.progressRef,
    setStatus: jobs.setStatus,
    setTick: jobs.setTick,
    act: jobs.act,
  })
  const search = useLibrarySearch()
  const { typing, markTyping } = useTypingGate()
  const chromeFocused = useChromeFocused()
  const keyboardNav = useKeyboardModality()
  const { downloadPhase, setDownloadPhase } = useDownloadPhase()
  const { coverFor, coverPending } = useCovers()
  const [sortBy, setSortBy] = useState<TrackSort>("artist")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [selection, setSelection] = useState<Selection>(emptySelection)
  const selectedPath = selection.anchor
  const [ingestUrl, setIngestUrl] = useState("")
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [trashAsk, setTrashAsk] = useState<PendingTrash | null>(null)
  const [dirtyAsk, setDirtyAsk] = useState<PendingDirty | null>(null)
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const afterDirty = useRef<(() => void) | null>(null)
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const sized = windowWidth > 0
  const sidebarMax = sized
    ? Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, windowWidth - SIDEBAR_EDGE - PLAYER_MIN))
    : SIDEBAR_MAX
  const layout = usePaneLayout({
    settingsRef: library.settingsRef,
    persistSettings: library.persistSettings,
    sidebarMax,
  })
  const sidebarShown = Math.min(layout.sidebarWidth, sidebarMax)
  const mainWidth = sized ? windowWidth - sidebarShown - SIDEBAR_EDGE : Number.POSITIVE_INFINITY

  const tracks = useMemo(() => {
    void jobs.tick
    return listTracks(library.session, library.view, {
      search: search.query,
      sortBy,
      sortDir,
    })
  }, [library.session, library.view, search.query, sortBy, sortDir, jobs.tick])

  const playback = usePlayback({
    settings: library.settings,
    persistSettings: library.persistSettings,
    session: library.session,
    tick: jobs.tick,
    tracks,
  })

  useAppBootstrap({
    setSettings: library.setSettings,
    setError: jobs.setError,
    setInspectorOpen: layout.setInspectorOpen,
    setSidebarWidth: layout.setSidebarWidth,
    setInspectorWidth: layout.setInspectorWidth,
    setQueue: playback.setQueue,
    setQueueReady: playback.setQueueReady,
    setSession: library.setSession,
    setSchema: library.setSchema,
    setStatus: jobs.setStatus,
    setTick: jobs.setTick,
    progressRef: jobs.progressRef,
  })

  const selected = useMemo(() => {
    void jobs.tick
    if (!library.session || !selectedPath) return null
    return library.session.cache.byPath(selectedPath) ?? null
  }, [library.session, selectedPath, jobs.tick])

  const selectedTracks = useMemo(() => {
    void jobs.tick
    return tracksByPaths(library.session, selection.paths)
  }, [library.session, selection.paths, jobs.tick])

  const keyNotation = resolveKeyNotation(library.settings.keyNotation)
  const inspector = useInspectorDraft(selected, keyNotation)
  const allTracks = useMemo(() => {
    void jobs.tick
    return library.session ? library.session.allTracks() : []
  }, [library.session, jobs.tick])

  useEffect(() => {
    setTrashAsk((pending) => (pending && pending.path !== selectedPath ? null : pending))
  }, [selectedPath])

  const orderedPaths = useMemo(() => tracks.map((track) => track.path), [tracks])
  const end = windowEnd(tracks.length, search.listStart)

  useEffect(() => {
    setSelection((current) => {
      const next = pruneSelection(orderedPaths, current)
      return sameSelection(current, next) ? current : next
    })
  }, [orderedPaths])

  useEffect(() => {
    const paths = tracks.slice(search.listStart, end).map((track) => track.path)
    if (selectedPath) paths.push(selectedPath)
    if (playback.nowPlaying) paths.push(playback.nowPlaying)
    covers.ensure(paths)
  }, [tracks, search.listStart, end, selectedPath, playback.nowPlaying])

  const setInspector = (open: boolean) => {
    layout.setInspectorOpen(open)
    void library.persistSettings({ ...library.settings, inspectorOpen: open })
  }

  const applySelection = (next: Selection) => {
    setSelection(next)
    setMenu(null)
    if (next.focus) {
      const index = orderedPaths.indexOf(next.focus)
      if (index >= 0) search.setListStart((start) => revealIndex(index, start, LIST_WINDOW))
    }
  }

  const guardThen = (nextPath: string | null, proceed: () => void) => {
    if (leavingDirtyTrack(inspector.tagsDirty, selectedPath, nextPath)) {
      afterDirty.current = proceed
      setDirtyAsk(requestDirtyConfirm(selectedPath!, trackTitle(selected!)))
      if (!layout.inspectorOpen) setInspector(true)
      return
    }
    proceed()
  }

  const persistLibraryFields = () => {
    if (!library.session || !selected) return
    const next = library.session.saveLibraryFields(selected.path, {
      bpm: inspector.bpm,
      key: inspector.key,
    })
    if (!next) return
    inspector.setBpm(formatBpm(next.bpm))
    inspector.setKey(formatKey(next.musicalKey, keyNotation))
    const changed =
      next.bpm !== selected.bpm ||
      next.musicalKey !== selected.musicalKey ||
      next.bpmUserEdited !== selected.bpmUserEdited ||
      next.keyUserEdited !== selected.keyUserEdited
    if (changed) jobs.setTick((value) => value + 1)
  }

  const applySelectionGuarded = (next: Selection) => {
    if (selected && next.anchor !== selected.path) persistLibraryFields()
    guardThen(next.anchor, () => {
      inspector.setCoverPath("")
      inspector.setCoverHint(null)
      applySelection(next)
    })
  }

  const goView = (next: View, stayPath: string | null) => {
    persistLibraryFields()
    guardThen(stayPath, () => {
      library.setView(next)
      search.setListStart(listStartForQueryChange)
      setSortOpen(false)
      search.clearSearch()
      setMenu(null)
    })
  }

  const saveSelectedTags = async () => {
    if (!library.session || !selected) return
    const cover = inspector.coverPath.trim()
      ? { mime: coverMime(inspector.coverPath.trim()), bytes: await Bun.file(inspector.coverPath.trim()).bytes() }
      : undefined
    const dest = await library.session.saveMetadata(selected.path, {
      tags: { ...inspector.tags, hasCover: Boolean(selected.hasCover || cover) },
      fields: inspector.fields,
      cover,
    })
    covers.evict(selected.path)
    if (dest !== selected.path) covers.evict(dest)
    retargetPlayback(selected.path, dest)
    playback.setQueue((current) => retargetQueue(current, selected.path, dest))
    inspector.setCoverPath("")
    applySelection({
      anchor: dest,
      focus: dest,
      paths: selection.paths.map((path) => (path === selected.path ? dest : path)),
    })
    notify({ kind: "success", title: "Tags saved" })
  }

  const runOnPaths = async (
    label: string,
    paths: string[],
    each: (path: string) => Promise<string | void>,
    verb: string,
    undoable?: boolean,
  ) => {
    if (!library.session) return
    const session = library.session
    await jobs.act(label, async () => {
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
            playback.setQueue((current) => retargetQueue(current, path, dest))
            if (undoable && previousRoom) relocated.push({ path: dest, room: previousRoom })
          }
        } catch (cause) {
          fail += 1
          firstFailure ??= bulkFailureDetail(track ?? null, path, cause)
        }
      }
      const title = summarizeBulk(verb, ok, fail)
      notify({
        kind: fail ? "error" : "success",
        title,
        detail: firstFailure,
        action: relocated.length ? { label: "Undo", id: stashUndo({ kind: "relocate", items: relocated }) } : undefined,
      })
      return title
    })
  }

  const performTrash = async (paths: string[]) => {
    if (!library.session) return
    const session = library.session
    const lostCurrent = Boolean(playback.queue.current && paths.includes(playback.queue.current))
    await jobs.act("Moving to Trash", async () => {
      let ok = 0
      let fail = 0
      let firstFailure: string | undefined
      const restored: { original: string; trashed: string }[] = []
      let nextQueue = playback.queue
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
      if (lostCurrent) playback.applyStep(advanceQueue(nextQueue, playback.isPlayable))
      else playback.commitQueue(nextQueue)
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
    if (!library.session) return
    const session = library.session
    const actionTracks = tracksByPaths(session, paths)
    if (id === "play") {
      const track = actionTracks[0]
      if (track?.playable) playback.toggleOrStart(track.path)
      return
    }
    if (id === "play-next") {
      const nextPaths = actionTracks.filter((track) => track.playable).map((track) => track.path)
      const current = playback.queueRef.current
      const next = queuePlayNext(current, nextPaths)
      if (!current.current && next.current) playback.applyStep({ queue: next, play: next.current, ended: false })
      else playback.commitQueue(next)
      return
    }
    if (id === "add-queue") {
      playback.setQueue(
        queueAdd(
          playback.queue,
          actionTracks.filter((track) => track.playable).map((track) => track.path),
        ),
      )
      return
    }
    if (id === "reveal") {
      const path = actionTracks[0]?.path
      if (path) {
        const ok = await revealPath(path)
        notify(
          ok
            ? { kind: "info", title: "Revealed in Finder" }
            : { kind: "error", title: "Couldn’t reveal file. Open the folder in Finder." },
        )
      }
      return
    }
    if (id === "copy-path") {
      const path = actionTracks[0]?.path
      if (path) {
        const ok = await copyText(path)
        notify(
          ok
            ? { kind: "success", title: "Path copied" }
            : { kind: "error", title: "Couldn’t copy path. Select the path in the inspector." },
        )
      }
      return
    }
    if (id === "identify") {
      await runOnPaths(
        "Identifying",
        paths,
        async (path) => {
          const result = await session.identifyPath(path)
          return "path" in result && result.path ? result.path : path
        },
        "Identified",
      )
      return
    }
    if (id === "process") {
      const eligible = actionTracks
        .filter((track) => track.playable && !track.processed && track.room === "inbox")
        .map((track) => track.path)
      await runOnPaths("Marking processed", eligible, (path) => session.markProcessed(path), "Processed")
      if (eligible.length) library.setView("collection")
      return
    }
    if (id === "dj-on") {
      const eligible = actionTracks.filter((track) => track.processed && track.room !== "dj").map((track) => track.path)
      await runOnPaths("Moving DJ library", eligible, (path) => session.setDjLibrary(path, true), "Added to DJ", true)
      return
    }
    if (id === "dj-off") {
      const eligible = actionTracks.filter((track) => track.room === "dj").map((track) => track.path)
      await runOnPaths(
        "Moving DJ library",
        eligible,
        (path) => session.setDjLibrary(path, false),
        "Removed from DJ",
        true,
      )
      return
    }
    if (id === "cold") {
      const eligible = actionTracks.filter((track) => track.room !== "cold").map((track) => track.path)
      await runOnPaths(
        "Moving to cold storage",
        eligible,
        (path) => session.moveToCold(path),
        "Moved to cold storage",
        true,
      )
      return
    }
    if (id === "trash") {
      const anchor = selectedPath && paths.includes(selectedPath) ? selectedPath : paths[0]
      if (!anchor) return
      setTrashAsk({ ...requestTrashConfirmMany(paths), path: anchor })
      if (!layout.inspectorOpen) setInspector(true)
    }
  }

  const undoToast = async (toast: (typeof toasts)[number]) => {
    if (!library.session || !toast.action) return
    const session = library.session
    const undo = undos.current.get(toast.action.id)
    if (!undo) return
    undos.current.delete(toast.action.id)
    if (undo.kind === "trash") {
      const items = undo.items
      await jobs.act("Restoring", async () => {
        for (const item of items) {
          const restored = await session.restoreFromTrash(item.original, item.trashed)
          retargetPlayback(item.original, restored.path)
          playback.setQueue((current) => retargetQueue(current, item.original, restored.path))
        }
        notify({
          kind: "success",
          title: items.length === 1 ? "Restored from Trash" : `Restored ${items.length} files`,
        })
        return "Restored"
      })
      return
    }
    const items = undo.items
    await jobs.act("Undoing move", async () => {
      for (const item of items) {
        const dest = await session.relocateToRoom(item.path, item.room)
        retargetPlayback(item.path, dest)
        playback.setQueue((current) => retargetQueue(current, item.path, dest))
      }
      notify({ kind: "success", title: "Move undone" })
      return "Undone"
    })
  }

  const startDownload = () => {
    if (!library.session) return
    const session = library.session
    setDownloadPhase(nextActionPhase(downloadPhase, "start"))
    void jobs.act("Downloading", async (signal) => {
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
    const nextRoom = paletteRoom(id)
    if (nextRoom) {
      goView(nextRoom, nextRoom !== "settings" && selected?.room === nextRoom ? selectedPath : null)
      return
    }
    if (id === "lib-rebuild" && library.session) {
      const session = library.session
      await jobs.act("Rebuilding index", async (signal) => {
        await session.rebuild((progress) => {
          jobs.progressRef.current = progress
          jobs.setStatus(formatProgress("Rebuilding", progress))
        }, signal)
        return "Index rebuilt"
      })
      return
    }
    if (id === "lib-identify" && library.session) {
      const session = library.session
      await jobs.act("Identifying inbox", async (signal) => {
        const report = await session.identifyInbox((progress) => {
          jobs.progressRef.current = progress
          jobs.setStatus(formatProgress("Identifying", progress))
        }, signal)
        return formatIdentifyStatus(report, session.tracks("inbox").length)
      })
      return
    }
    if (id === "lib-cancel") {
      jobs.abortRef.current?.abort()
      return
    }
    if (id === "play-toggle") {
      playback.toggleOrStart(selected?.playable ? selected.path : playback.nowPlaying)
      return
    }
    if (id === "toggle-inspector") {
      setInspector(!layout.inspectorOpen)
      return
    }
    if (id === "toggle-now-playing") {
      playback.setNowPlayingOpen((open) => !open)
      return
    }
    if (id === "queue-next") {
      playback.applyStep(advanceQueue(playback.queueRef.current, playback.isPlayable, { manual: true }))
      return
    }
    if (id === "queue-prev") {
      playback.applyStep(retreatQueue(playback.queueRef.current, playback.isPlayable, player.snapshot().positionSecs))
      return
    }
    if (id === "queue-shuffle") {
      playback.setQueue(setShuffle(playback.queue, !playback.queue.shuffle))
      return
    }
    if (id === "queue-repeat") {
      playback.setQueue(cycleRepeat(playback.queue))
      return
    }
    if (id === "queue-clear") {
      playback.setQueue(clearQueued(playback.queue))
      return
    }
    const action = paletteTrackAction(id)
    if (action)
      await performAction(action, selection.paths.length ? selection.paths : selectedPath ? [selectedPath] : [])
  }

  const rebuild = () => {
    if (!library.session) return
    const session = library.session
    void jobs.act("Rebuilding index", async (signal) => {
      await session.rebuild((progress) => {
        jobs.progressRef.current = progress
        jobs.setStatus(formatProgress("Rebuilding", progress))
      }, signal)
      return "Index rebuilt"
    })
  }

  const identifyInbox = () => {
    if (!library.session) return
    const session = library.session
    void jobs.act("Identifying inbox", async (signal) => {
      const report = await session.identifyInbox((progress) => {
        jobs.progressRef.current = progress
        jobs.setStatus(formatProgress("Identifying", progress))
      }, signal)
      return formatIdentifyStatus(report, session.tracks("inbox").length)
    })
  }

  const handlePointerMove = (event: { x?: number; pressedButton?: number }) => {
    if (event.x == null) return
    if (layout.resizeDrag.current) layout.moveResize(event.x)
    else playback.dragScrub(event.x, event.pressedButton)
  }

  const handlePointerUp = () => {
    setFocusModality("pointer")
    if (layout.resizeDrag.current) layout.endResize()
    else playback.scrubEnd.current?.()
  }

  const libraryView = library.view === "settings" ? "inbox" : library.view

  return (
    <AppShell
      sidebarWidth={sidebarShown}
      view={library.view}
      counts={library.counts}
      selected={selected}
      selectedPath={selectedPath}
      onGo={goView}
      onSidebarDragStart={(x) => layout.beginResize("sidebar", x)}
      onSidebarStep={(deltaX) => layout.stepResize("sidebar", deltaX)}
      onMouseMove={handlePointerMove}
      onMouseUp={handlePointerUp}
      onKeyDown={(event) => {
        const key = event.key ?? event.keyChar ?? ""
        if (isNavigationKey(key, event.modifiers)) setFocusModality("keyboard")
        const command = interpretKey(key, event.modifiers, {
          typing: typing > 0,
          chrome: chromeFocused,
        })
        if (!command) return
        const action = resolveAppCommand(
          command,
          {
            paletteOpen,
            nowPlayingOpen: playback.nowPlayingOpen,
            menu,
            sortOpen,
            dirtyAsk,
            trashAsk,
            toastCount: toasts.length,
          },
          key,
        )
        if (!action || action.type === "ignore") return
        if (action.type === "toggle-palette") {
          setMenu(null)
          setSortOpen(false)
          setPaletteOpen((open) => !open)
        } else if (action.type === "toggle-inspector") setInspector(!layout.inspectorOpen)
        else if (action.type === "dismiss") {
          if (action.target === "palette") setPaletteOpen(false)
          else if (action.target === "now-playing") playback.setNowPlayingOpen(false)
          else if (action.target === "menu") setMenu(null)
          else if (action.target === "sort") setSortOpen(false)
          else if (action.target === "dirty") {
            setDirtyAsk(null)
            afterDirty.current = null
          } else if (action.target === "trash") setTrashAsk(null)
          else if (action.target === "toast") setToasts((queue) => queue.slice(0, -1))
        } else if (action.type === "play-pause") {
          playback.toggleOrStart(selected?.playable ? selected.path : playback.nowPlaying)
        } else if (action.type === "play-selected") {
          if (selected?.playable) playback.toggleOrStart(selected.path)
        } else if (action.type === "queue-prev") {
          playback.applyStep(
            retreatQueue(playback.queueRef.current, playback.isPlayable, player.snapshot().positionSecs),
          )
        } else if (action.type === "queue-next") {
          playback.applyStep(advanceQueue(playback.queueRef.current, playback.isPlayable, { manual: true }))
        } else if (action.type === "toggle-mute") {
          playback.toggleMute()
        } else if (action.type === "seek") {
          const snap = player.snapshot()
          seekIfLoaded(seekTarget(snap.positionSecs, snap.durationSecs || 0, action.delta))
        } else if (action.type === "move") {
          applySelectionGuarded(moveSelect(orderedPaths, selection, action.delta, action.extend))
        } else if (action.type === "move-edge") {
          applySelectionGuarded(moveToEdge(orderedPaths, selection, action.edge, action.extend))
        } else if (action.type === "select-all") {
          applySelectionGuarded(selectAll(orderedPaths, selection))
        }
      }}
      overlays={
        <>
          <LibraryOverlays
            toasts={toasts}
            onToasts={setToasts}
            onUndo={undoToast}
            paletteOpen={paletteOpen}
            paletteContext={{
              hasSession: Boolean(library.session),
              busy: jobs.busy,
              inspectorOpen: layout.inspectorOpen,
              playing: playback.isPlaying,
              shuffle: playback.queue.shuffle,
              inboxCount: library.counts.inbox,
              selectedCount: selection.paths.length,
              selectedPlayable: Boolean(selected?.playable),
              canQueue: selectedTracks.some((track) => track.playable),
              canProcess: selectedTracks.some((track) => track.playable && !track.processed && track.room === "inbox"),
              canDjOn: selectedTracks.some((track) => track.processed && track.room !== "dj"),
              canDjOff: selectedTracks.some((track) => track.room === "dj"),
              canCold: selectedTracks.some((track) => track.room !== "cold"),
            }}
            onTyping={markTyping}
            onClosePalette={() => setPaletteOpen(false)}
            onRunPalette={runPalette}
            menu={menu}
            menuTracks={selectedTracks}
            selected={selected}
            selectionPaths={selection.paths}
            onPickAction={performAction}
            onCloseMenu={() => setMenu(null)}
          />
          <PointerCapture
            active={playback.scrubbing || layout.resizing}
            onMouseMove={handlePointerMove}
            onMouseUp={() => {
              if (layout.resizeDrag.current) layout.endResize()
              else playback.scrubEnd.current?.()
            }}
          />
        </>
      }
    >
      {!library.session ? (
        <SetupPane
          settings={library.settings}
          setSettings={library.setSettings}
          onOpen={library.openVault}
          busy={jobs.busy}
          error={jobs.error}
          onTyping={markTyping}
        />
      ) : library.view === "settings" ? (
        <SettingsPane
          settings={library.settings}
          session={library.session}
          schema={library.schema}
          newFieldKey={library.newFieldKey}
          newFieldLabel={library.newFieldLabel}
          setNewFieldKey={library.setNewFieldKey}
          setNewFieldLabel={library.setNewFieldLabel}
          onSavePaths={async (next) => {
            await library.openVault(next.vaultPath ?? library.session!.settings.vaultPath, next)
          }}
          onChangeKeyNotation={(notation) => {
            void library.persistSettings({ ...library.settings, keyNotation: notation })
          }}
          onAddField={() =>
            jobs.act("Saving field", async () => {
              const field = {
                key: library.newFieldKey.trim(),
                label: library.newFieldLabel.trim() || library.newFieldKey.trim(),
                kind: "string" as const,
              }
              if (!field.key) return
              library.setSchema((await library.session!.addField(field)).fields)
              library.setNewFieldKey("")
              library.setNewFieldLabel("")
            })
          }
          onRemoveField={(key) =>
            jobs.act("Removing field", async () => {
              library.setSchema((await library.session!.removeField(key)).fields)
            })
          }
          busy={jobs.busy}
          onTyping={markTyping}
        />
      ) : (
        <LibraryRoom
          view={libraryView}
          inspectorOpen={layout.inspectorOpen}
          inspectorWidth={layout.inspectorWidth}
          onToggleInspector={() => setInspector(!layout.inspectorOpen)}
          onInspectorDragStart={(x) => layout.beginResize("inspector", x)}
          onInspectorStep={(deltaX) => layout.stepResize("inspector", deltaX)}
          sortBy={sortBy}
          sortDir={sortDir}
          sortOpen={sortOpen}
          onOpenChange={setSortOpen}
          onSortBy={(value) => {
            setSortBy(value)
            search.setListStart(listStartForQueryChange)
          }}
          onSortDir={(value) => {
            setSortDir(value)
            search.setListStart(listStartForQueryChange)
          }}
          searchDraft={search.searchDraft}
          onSearchDraft={(value) => {
            search.setSearchDraft(value)
            search.applySearch(value)
          }}
          onTyping={markTyping}
          busy={jobs.busy}
          onRebuild={rebuild}
          onIdentify={identifyInbox}
          ingestUrl={ingestUrl}
          onIngestUrl={setIngestUrl}
          downloadPhase={downloadPhase}
          onDownload={startDownload}
          reviews={library.reviews}
          lookupReview={(path) => library.session?.cache.byPath(path) ?? null}
          onDecideReview={(item: NearMissRecord, decision: NearMissDecision) =>
            jobs.act("Updating review", async () => {
              await library.session!.resolveNearMiss(item.path, item.candidate, decision)
              notify({ kind: "success", title: nearMissToastTitle(decision) })
              return "Reviewed"
            })
          }
          query={search.query}
          tracks={tracks}
          selection={selection}
          listStart={search.listStart}
          nowPlaying={playback.nowPlaying}
          isPlaying={playback.isPlaying}
          keyboardNav={keyboardNav}
          compactBar={mainWidth - (layout.inspectorOpen ? layout.inspectorWidth : 0) < SELECTION_BAR_FULL_MIN}
          coverFor={coverFor}
          coverPending={coverPending}
          keyNotation={keyNotation}
          onClearSearch={search.clearSearch}
          onPlayNext={() => void performAction("play-next", selection.paths)}
          onAddQueue={() => void performAction("add-queue", selection.paths)}
          onMore={(event) => {
            const anchor = selection.anchor ?? selection.paths[0]
            if (anchor) setMenu({ path: anchor, x: event?.x ?? 0, y: event?.y ?? 0 })
          }}
          onTrash={() => void performAction("trash", selection.paths)}
          onClearSelection={() => applySelectionGuarded(emptySelection())}
          onVisibleRange={search.setListStart}
          onSelect={(next) => {
            setSortOpen(false)
            applySelectionGuarded(next)
          }}
          onPlay={(path) => playback.toggleOrStart(path)}
          onMenu={(path, x, y, next) => {
            applySelectionGuarded(next)
            if (menuAfterSelect(inspector.tagsDirty, selectedPath, next.anchor)) {
              setMenu({ path, x, y })
            }
          }}
          selected={selected}
          tags={inspector.tags}
          setTags={inspector.setTags}
          fields={inspector.fields}
          setFields={inspector.setFields}
          bpm={inspector.bpm}
          setBpm={inspector.setBpm}
          musicalKey={inspector.key}
          setMusicalKey={inspector.setKey}
          schema={library.schema}
          coverPath={inspector.coverPath}
          setCoverPath={inspector.setCoverPath}
          coverHint={inspector.coverHint}
          dirtyAsk={dirtyAsk}
          trashAsk={trashAsk}
          onBrowseCover={async () => {
            const path = await pickCoverFile("Choose cover art")
            if (path && isCoverFile(path)) {
              inspector.setCoverPath(path)
              inspector.setCoverHint(null)
            } else inspector.setCoverHint(coverPickHint())
          }}
          onDropCover={(path) => {
            if (isCoverFile(path)) {
              inspector.setCoverPath(path)
              inspector.setCoverHint(null)
            } else inspector.setCoverHint("Drop a JPEG, PNG, GIF, or WebP file.")
          }}
          onSave={() => selected && jobs.act("Writing tags", () => saveSelectedTags())}
          onSaveLibraryFields={persistLibraryFields}
          onProcessed={() => selected && void performAction("process", [selected.path])}
          onDj={(on) => selected && void performAction(on ? "dj-on" : "dj-off", [selected.path])}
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
            void jobs.act("Writing tags", async () => {
              await saveSelectedTags()
              afterDirty.current?.()
              afterDirty.current = null
            })
          }}
          onDirtyDiscard={() => {
            setDirtyAsk(null)
            inspector.setCoverPath("")
            afterDirty.current?.()
            afterDirty.current = null
          }}
          onDirtyStay={() => {
            setDirtyAsk(null)
            afterDirty.current = null
          }}
        />
      )}

      {library.session ? (
        <PlayerBar
          cardMaxHeight={
            windowHeight > 0 ? windowHeight - TITLEBAR_CLEARANCE - measure.player - measure.status - GAP.lg : undefined
          }
          tracks={allTracks}
          coverSrc={coverFor(playback.nowPlaying)}
          coverLoading={coverPending(playback.nowPlaying)}
          expanded={playback.nowPlayingOpen}
          upcoming={upcoming(playback.queue)}
          shuffle={playback.queue.shuffle}
          repeat={playback.queue.repeat}
          inspectorOpen={layout.inspectorOpen}
          onToggleExpand={() => playback.setNowPlayingOpen((open) => !open)}
          onToggleInspector={() => setInspector(!layout.inspectorOpen)}
          onReveal={() => {
            if (!playback.nowPlaying) return
            void revealPath(playback.nowPlaying).then((ok) =>
              notify(
                ok
                  ? { kind: "info", title: "Revealed in Finder" }
                  : { kind: "error", title: "Couldn’t reveal file. Open the folder in Finder." },
              ),
            )
          }}
          onStart={
            selected?.playable
              ? () => playback.toggleOrStart(selected.path)
              : playback.queue.current
                ? () =>
                    playback.applyStep({
                      queue: playback.queueRef.current,
                      play: playback.queueRef.current.current,
                      ended: false,
                    })
                : upcoming(playback.queue).length
                  ? () => playback.applyStep(advanceQueue(playback.queueRef.current, playback.isPlayable))
                  : undefined
          }
          onPrev={() =>
            playback.applyStep(
              retreatQueue(playback.queueRef.current, playback.isPlayable, player.snapshot().positionSecs),
            )
          }
          onNext={() =>
            playback.applyStep(advanceQueue(playback.queueRef.current, playback.isPlayable, { manual: true }))
          }
          onShuffle={() => playback.setQueue(setShuffle(playback.queue, !playback.queue.shuffle))}
          onRepeat={() => playback.setQueue(cycleRepeat(playback.queue))}
          onQueueMove={(index, delta) => playback.setQueue(moveQueued(playback.queue, index, delta))}
          onQueueRemove={(index) => playback.setQueue(removeQueued(playback.queue, index))}
          onQueueClear={() => playback.setQueue(clearQueued(playback.queue))}
          onQueueJump={(index) => playback.applyStep(jumpQueued(playback.queueRef.current, index))}
          onPlayingPath={(path, playing) => {
            playback.setNowPlaying(path)
            playback.setIsPlaying(playing)
          }}
          onTrackEnded={() => playback.applyStep(advanceQueue(playback.queueRef.current, playback.isPlayable))}
          onScrubDrag={(move, finish) => {
            playback.scrubMove.current = move
            playback.scrubEnd.current = finish
            playback.setScrubbing(Boolean(move))
          }}
          speed={clampSpeed(library.settings.playbackSpeed)}
          onSpeedChange={(next) => void library.persistSettings({ ...library.settings, playbackSpeed: next })}
          muted={Boolean(library.settings.muted)}
          onMute={playback.toggleMute}
          onVolumeChange={(volume) => playback.applyVolume(volume)}
        />
      ) : null}

      <Divider />
      <StatusBar
        error={jobs.error}
        status={jobs.status}
        toasts={toasts}
        busy={jobs.busy}
        progress={jobs.progressRef.current}
        onCancel={() => jobs.abortRef.current?.abort()}
        onDismiss={() => jobs.setError(null)}
      />
    </AppShell>
  )
}
