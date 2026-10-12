import { useEffect, useMemo, useRef, useState } from "react"
import { writeCover } from "@muse/identity"
import {
  formatDuration,
  formatIdentifyStatus,
  formatIngestStatus,
  formatQualityBadge,
  formatSource,
  trackArtistLine,
  trackTitle,
  type AppSettings,
  type Room,
  type SchemaField,
  type TrackRecord,
  type TrackSort,
} from "@muse/domain"

import { interpretKey, seekTarget } from "./app-keys.ts"
import { useChromeFocused } from "./chrome-focus.ts"
import { Button } from "./components/ui/button.tsx"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { EmptyState } from "./components/ui/empty-state.tsx"
import { SearchField, TextField } from "./components/ui/field.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { Page } from "./components/ui/page.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
import { SectionCard } from "./components/ui/section-card.tsx"
import { SortMenu } from "./components/ui/sort-menu.tsx"
import { covers } from "./cover-cache.ts"
import {
  draftDirty,
  folderPickHint,
  inboxRefreshFail,
  inspectorShortcutLabel,
  recoverStatus,
  roomEmptyDetail,
  roomEmptyTitle,
  searchEmptyDetail,
  searchEmptyTitle,
} from "./empty-copy.ts"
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
import { decideTrash, requestTrashConfirm, type PendingTrash } from "./trash-confirm.ts"
import { PlayerBar } from "./player-bar.tsx"
import { player, retargetPlayback, stopIfPlaying, togglePlayback } from "./player-runtime.ts"
import { formatProgress, inboxRefreshNote, INBOX_REFRESH_MS, nextStatusAfterRefresh } from "./job-status.ts"
import { loadAppSettings, MuseSession, openSession, saveAppSettings } from "./runtime.ts"
import { color, measure, radius, SIDEBAR_WIDTH, space, stroke, TITLEBAR_CLEARANCE } from "./theme.ts"

type View = Room | "settings"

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
  const [sortBy, setSortBy] = useState<TrackSort>("artist")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [selection, setSelection] = useState<Selection>(emptySelection)
  const selectedPath = selection.anchor
  const [typing, setTyping] = useState(0)
  const chromeFocused = useChromeFocused()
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
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [sortOpen, setSortOpen] = useState(false)
  const [trashAsk, setTrashAsk] = useState<PendingTrash | null>(null)
  const scrubMove = useRef<((x: number) => void) | null>(null)
  const scrubEnd = useRef<(() => void) | null>(null)
  const [scrubbing, setScrubbing] = useState(false)

  useEffect(() => covers.subscribe(() => setCoverTick((value) => value + 1)), [])

  useEffect(() => {
    void (async () => {
      const loaded = await loadAppSettings()
      setSettings(loaded)
      setInspectorOpen(loaded.inspectorOpen !== false)
      if (loaded.vaultPath) {
        try {
          const opened = await openSession(loaded)
          setSession(opened)
          setSchema((await opened.schema()).fields)
          setStatus(`Vault · ${opened.settings.vaultPath}`)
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

  const act = async (label: string, run: () => Promise<string | void>) => {
    setRunningJob(label)
    setError(null)
    setStatus(label)
    try {
      const result = await run()
      setTick((value) => value + 1)
      setStatus(typeof result === "string" && result.trim() ? result : "Ready")
    } catch (cause) {
      setError(recoverStatus(cause instanceof Error ? cause.message : String(cause)))
      setStatus("Ready")
    } finally {
      setRunningJob(null)
    }
  }

  const persistSettings = async (next: AppSettings) => {
    setSettings(next)
    await saveAppSettings(next)
  }

  const setInspector = (open: boolean) => {
    setInspectorOpen(open)
    void persistSettings({ ...settings, inspectorOpen: open })
  }

  const coverFor = (path: string | null | undefined) => {
    void coverTick
    return path ? covers.peek(path) ?? null : null
  }

  const openVault = async (path: string) => {
    await act("Opening vault", async () => {
      const next = { ...settings, vaultPath: path }
      await persistSettings(next)
      const opened = await openSession(next)
      setSession(opened)
      setSchema((await opened.schema()).fields)
      setView("inbox")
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
    if (next.focus) {
      const index = orderedPaths.indexOf(next.focus)
      if (index >= 0) setListStart((start) => revealIndex(index, start, WINDOW))
    }
  }

  return (
    <div
      onMouseMove={(event) => {
        if (event.x != null) scrubMove.current?.(event.x)
      }}
      onMouseUp={() => scrubEnd.current?.()}
      onKeyDown={(event) => {
        const command = interpretKey(event.key ?? event.keyChar ?? "", event.modifiers, {
          typing: typing > 0,
          chrome: chromeFocused,
        })
        if (!command) return
        if (command.type === "toggle-inspector") setInspector(!inspectorOpen)
        else if (command.type === "dismiss") {
          setTrashAsk(null)
          setSortOpen(false)
        } else if (command.type === "play-pause") {
          togglePlayback(selected?.playable ? selected.path : nowPlaying)
        } else if (command.type === "play-selected") {
          if (selected?.playable) togglePlayback(selected.path)
        } else if (command.type === "seek") {
          const snap = player.snapshot()
          player.seek(seekTarget(snap.positionSecs, snap.durationSecs || 0, command.delta))
        } else if (command.type === "move") {
          applySelection(moveSelect(orderedPaths, selection, command.delta, command.extend))
        } else if (command.type === "move-edge") {
          applySelection(moveToEdge(orderedPaths, selection, command.edge, command.extend))
        } else if (command.type === "select-all") {
          applySelection(selectAll(orderedPaths, selection))
        }
      }}
      style={{
        display: "flex",
        flexDirection: "row",
        height: "100%",
        position: "relative",
        backgroundColor: color.canvas,
        selectionColor: color.accentMuted,
      }}
      tabIndex={0}
      autoFocus
    >
      <div
        style={{
          width: SIDEBAR_WIDTH,
          flexShrink: 0,
          height: "100%",
          backgroundColor: color.sidebar,
          paddingTop: TITLEBAR_CLEARANCE,
          paddingLeft: space[3],
          paddingRight: space[3],
          display: "flex",
          flexDirection: "column",
          gap: space[2],
        }}
      >
        <div style={{ paddingLeft: space[2], paddingRight: space[2], paddingBottom: space[2] }}>
          <Txt size="title" weight="bold">
            Muse
          </Txt>
          <Txt tone="tertiary" size="micro" style={{ paddingTop: space[1] }}>
            Workshop before the booth
          </Txt>
        </div>
        {VIEWS.map((entry) => (
          <SidebarRow
            key={entry.id}
            icon={entry.icon}
            label={entry.label}
            count={entry.id === "settings" ? undefined : counts[entry.id]}
            active={view === entry.id}
            onClick={() => {
              setView(entry.id)
              setListStart(0)
              setSortOpen(false)
              setQuery("")
            }}
          />
        ))}
      </div>
      <div style={{ width: stroke.hairline, height: "100%", backgroundColor: color.divider, flexShrink: 0 }} />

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
              await persistSettings(next)
              await openVault(next.vaultPath ?? session.settings.vaultPath)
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
          <div style={{ flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "row" }}>
            <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  paddingTop: TITLEBAR_CLEARANCE,
                  paddingLeft: space[5],
                  paddingRight: space[5],
                  paddingBottom: space[3],
                  display: "flex",
                  flexDirection: "column",
                  gap: space[3],
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[3] }}>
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
                </div>
                <div style={{ display: "flex", flexDirection: "row", gap: space[2], alignItems: "flex-end" }}>
                  <SearchField
                    value={query}
                    placeholder="Title, artist, album"
                    onFocusChange={markTyping}
                    onChange={(value) => {
                      setQuery(value)
                      setListStart(0)
                    }}
                  />
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      act("Rebuilding index", async () => {
                        await session.rebuild((progress) => setStatus(formatProgress("Rebuilding", progress)))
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
                        act("Identifying inbox", async () => {
                          const report = await session.identifyInbox((progress) =>
                            setStatus(formatProgress("Identifying", progress)),
                          )
                          return formatIdentifyStatus(report, session.tracks("inbox").length)
                        })
                      }
                    >
                      Identify
                    </Button>
                  ) : null}
                </div>
                {view === "inbox" ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      gap: space[2],
                      alignItems: "flex-end",
                    }}
                  >
                    <div style={{ flexGrow: 1 }}>
                      <TextField
                        label="Ingest URL"
                        value={ingestUrl}
                        placeholder="yt-dlp / SoundCloud URL"
                        onChange={setIngestUrl}
                        onFocusChange={markTyping}
                      />
                    </div>
                    <Button
                      disabled={busy || !ingestUrl.trim()}
                      onClick={() =>
                        act("Downloading", async () => {
                          const result = await session.ingest(ingestUrl.trim())
                          setIngestUrl("")
                          return formatIngestStatus(result)
                        })
                      }
                    >
                      Download
                    </Button>
                  </div>
                ) : null}
                {view === "inbox" ? (
                  <Txt tone="tertiary" size="caption">
                    Files dropped in Finder show up here. Identify to resolve keepers. A download is not identity.
                  </Txt>
                ) : view === "collection" ? (
                  <Txt tone="tertiary" size="caption">
                    Processed keepers. Search and sort stay in this room.
                  </Txt>
                ) : view === "dj" ? (
                  <Txt tone="tertiary" size="caption">
                    Tracks in the DJ folder. Toggle lives on a processed track.
                  </Txt>
                ) : (
                  <Txt tone="tertiary" size="caption">
                    Same-format losers. They stay on disk.
                  </Txt>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  height: measure.controlSm,
                  minHeight: measure.controlSm,
                  maxHeight: measure.controlSm,
                  paddingLeft: space[3],
                  paddingRight: space[4],
                  flexShrink: 0,
                  borderWidth: stroke.hairline,
                  borderColor: color.border,
                }}
              >
                <div style={{ width: measure.thumb, flexShrink: 0 }} />
                <Txt tone="tertiary" size="micro" style={{ flexGrow: 1, paddingLeft: space[3] }}>
                  Name
                </Txt>
                <Txt tone="tertiary" size="micro" style={{ width: measure.durationCol, flexShrink: 0 }}>
                  Time
                </Txt>
                <Txt tone="tertiary" size="micro" style={{ width: measure.badgeCol, flexShrink: 0 }}>
                  Quality
                </Txt>
              </div>

              {tracks.length === 0 ? (
                query.trim() ? (
                  <EmptyState
                    title={searchEmptyTitle(query)}
                    detail={searchEmptyDetail()}
                    action={
                      <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState title={roomEmptyTitle(view)} detail={roomEmptyDetail(view)} />
                )
              ) : (
                <virtual-list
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
                      playing={track.path === nowPlaying && isPlaying}
                      coverSrc={coverFor(track.path)}
                      onSelect={(event) => {
                        setSortOpen(false)
                        applySelection(clickSelect(orderedPaths, selection, track.path, clickModsFromEvent(event)))
                      }}
                      onPlay={() => track.playable && togglePlayback(track.path)}
                    />
                  ))}
                </virtual-list>
              )}
            </div>

            <Inspector
              open={inspectorOpen}
              selected={selected}
              tags={tags}
              setTags={setTags}
              fields={fields}
              setFields={setFields}
              schema={schema}
              onTyping={markTyping}
              coverSrc={coverFor(selectedPath)}
              coverPath={coverPath}
              setCoverPath={setCoverPath}
              busy={busy}
              playing={selected?.path === nowPlaying && isPlaying}
              onPlay={() => selected?.playable && togglePlayback(selected.path)}
              onSave={() =>
                selected &&
                act("Writing tags", async () => {
                  const dest = await session.saveMetadata(selected.path, {
                    tags: { ...tags, hasCover: selected.hasCover },
                    fields,
                  })
                  if (coverPath.trim()) {
                    const bytes = await Bun.file(coverPath.trim()).bytes()
                    const mime = coverPath.endsWith(".png") ? "image/png" : "image/jpeg"
                    writeCover(dest, mime, Buffer.from(bytes))
                    await session.rebuild()
                  }
                  retargetPlayback(selected.path, dest)
                  applySelection({ anchor: dest, focus: dest, paths: [dest] })
                })
              }
              onProcessed={() =>
                selected &&
                act("Marking processed", async () => {
                  const dest = await session.markProcessed(selected.path)
                  retargetPlayback(selected.path, dest)
                  applySelection({ anchor: dest, focus: dest, paths: [dest] })
                  setView("collection")
                })
              }
              onDj={(on) =>
                selected &&
                act("Moving DJ library", async () => {
                  const dest = await session.setDjLibrary(selected.path, on)
                  retargetPlayback(selected.path, dest)
                  applySelection({ anchor: dest, focus: dest, paths: [dest] })
                })
              }
              trashAsk={trashAsk}
              onAskTrash={() => {
                if (selected) setTrashAsk(requestTrashConfirm(selected.path))
              }}
              onCancelTrash={() => setTrashAsk(null)}
              onConfirmTrash={() => {
                const decision = decideTrash(trashAsk, "confirm")
                setTrashAsk(null)
                if (!decision.confirmed || !decision.path) return
                const path = decision.path
                void act("Moving to Trash", async () => {
                  const result = await session.deleteUnplayable(path, { confirmed: decision.confirmed })
                  if (!result.trashed) return
                  stopIfPlaying(path)
                  applySelection(emptySelection())
                })
              }}
            />
          </div>
        )}

        {session ? (
          <PlayerBar
            tracks={allTracks}
            coverSrc={coverFor(nowPlaying)}
            onPlayingPath={(path, playing) => {
              setNowPlaying(path)
              setIsPlaying(playing)
            }}
            onScrubDrag={(move, finish) => {
              scrubMove.current = move
              scrubEnd.current = finish
              setScrubbing(Boolean(move))
            }}
          />
        ) : null}

        <div
          style={{
            height: measure.status,
            minHeight: measure.status,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            paddingLeft: space[4],
            paddingRight: space[4],
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: space[2],
          }}
        >
          <Txt tone={error ? "text" : "tertiary"} size="micro" style={{ flexGrow: 1, minWidth: 0 }} truncate>
            {error ?? status}
          </Txt>
          {error ? (
            <Button size="sm" variant="ghost" onClick={() => setError(null)}>
              Dismiss
            </Button>
          ) : null}
        </div>
      </div>
      {scrubbing ? (
        <div
          testId="seek-capture"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: "100%",
            height: "100%",
            cursor: "default",
          }}
          onMouseMove={(event) => {
            if (event.x != null) scrubMove.current?.(event.x)
          }}
          onMouseUp={() => scrubEnd.current?.()}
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
  playing,
  coverSrc,
  onSelect,
  onPlay,
}: {
  track: TrackRecord
  index: number
  selected: boolean
  focused: boolean
  playing: boolean
  coverSrc: string | null
  onSelect: (event: { modifiers?: { shift?: boolean; cmd?: boolean; ctrl?: boolean }; clickCount?: number }) => void
  onPlay: () => void
}) {
  void index
  const title = trackTitle(track)
  const artist = trackArtistLine(track)
  const quality = formatQualityBadge(track)
  const fill = focused ? color.overlayStrong : selected ? color.rowSelected : "transparent"
  return (
    <div
      style={{
        width: "100%",
        alignSelf: "stretch",
        height: measure.row,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        overflow: "hidden",
        flexShrink: 0,
        backgroundColor: fill,
        borderWidth: stroke.hairline,
        borderColor: focused ? color.accent : color.divider,
        hover: { backgroundColor: selected || focused ? fill : color.overlay },
      }}
    >
      <div
        onClick={(event) => {
          onSelect(event)
          if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
        }}
        onAuxClick={(event) => {
          if (event.isRightClick) onSelect({ modifiers: undefined, clickCount: 1 })
        }}
        style={{
          flexGrow: 1,
          minWidth: 0,
          height: measure.row,
          paddingLeft: space[3],
          paddingRight: space[4],
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: space[3],
        }}
      >
        <div
          testId={playing ? "Pause" : "Play"}
          onClick={() => {
            if (track.playable) onPlay()
          }}
          style={{
            width: measure.thumb,
            height: measure.thumb,
            flexShrink: 0,
            cursor: "default",
          }}
        >
          <CoverArt src={coverSrc} size={measure.thumb} />
        </div>
        <div
          style={{
            flexGrow: 1,
            minWidth: 0,
            height: 32,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 1,
          }}
        >
          <Txt tone={playing ? "accent" : "text"} size="body" weight="medium" truncate>
            {title}
          </Txt>
          {(() => {
            const meta = [artist || null, track.playable ? null : "Unplayable"].filter(Boolean).join(" · ")
            return meta ? (
              <Txt tone="tertiary" size="micro" truncate>
                {meta}
              </Txt>
            ) : null
          })()}
        </div>
        <Txt tone="tertiary" size="micro" mono style={{ width: measure.durationCol, flexShrink: 0 }}>
          {formatDuration(track.durationSecs)}
        </Txt>
        <QualityBadge label={quality} />
      </div>
    </div>
  )
}

function InspectorToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <IconButton
      name="panel"
      label={inspectorShortcutLabel(open)}
      tone={open ? "active" : "ghost"}
      onClick={onToggle}
    />
  )
}

function Inspector({
  open,
  selected,
  tags,
  setTags,
  fields,
  setFields,
  schema,
  coverSrc,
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
}: {
  open: boolean
  selected: TrackRecord | null
  tags: typeof emptyTags
  setTags: (tags: typeof emptyTags) => void
  fields: Record<string, string>
  setFields: (fields: Record<string, string>) => void
  schema: SchemaField[]
  onTyping: (focused: boolean) => void
  coverSrc: string | null
  coverPath: string
  setCoverPath: (value: string) => void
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
}) {
  if (!open) return null

  const source = selected ? formatSource(selected.source) : ""
  const quality = selected ? formatQualityBadge(selected) : ""
  const tagsDirty = selected
    ? draftDirty(
        {
          title: selected.title ?? "",
          artist: selected.artist ?? "",
          albumArtist: selected.albumArtist ?? "",
          album: selected.album ?? "",
          date: selected.date ?? "",
          trackNumber: selected.trackNumber ?? "",
          genres: selected.genres ?? "",
          remixer: selected.remixer ?? "",
          label: selected.label ?? "",
        },
        tags,
      ) ||
      draftDirty(selected.fields, fields) ||
      Boolean(coverPath.trim())
    : false

  return (
    <div
      style={{
        width: measure.inspector,
        flexShrink: 0,
        height: "100%",
        borderWidth: stroke.hairline,
        borderColor: color.border,
        paddingTop: TITLEBAR_CLEARANCE,
        paddingLeft: space[3],
        paddingRight: space[3],
        paddingBottom: space[4],
        overflow: "scroll",
        display: "flex",
        flexDirection: "column",
        gap: space[3],
      }}
    >
      {!selected ? (
        <EmptyState title="No track selected" detail="Click a row, or use the arrows. Inspector follows the last click." />
      ) : (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: space[2], paddingTop: space[1] }}>
            <CoverArt src={coverSrc} size={measure.cover} radius={radius.lg} />
            <Txt size="title" weight="semibold" truncate>
              {trackTitle(selected)}
            </Txt>
            {trackArtistLine(selected) ? (
              <Txt tone="tertiary" size="caption" truncate>
                {trackArtistLine(selected)}
              </Txt>
            ) : null}
            <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
              {source ? (
                <Txt tone="tertiary" size="micro">
                  {source}
                </Txt>
              ) : null}
              {selected.format ? (
                <Txt tone="tertiary" size="micro">
                  {selected.format.toUpperCase()}
                </Txt>
              ) : null}
              <QualityBadge label={quality} />
            </div>
          </div>
          <SectionCard
            compact
            title="Tags"
            description="Written back to the file. Identity stays in this vault."
            actions={
              <>
                {tagsDirty ? (
                  <Txt tone="tertiary" size="micro">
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
            <TextField
              label="Cover file"
              value={coverPath}
              onChange={setCoverPath}
              placeholder="/path/to/art.jpg"
              onFocusChange={onTyping}
            />
          </SectionCard>
          <SectionCard compact title="Playback" description="Play this file or move it to the next room.">
            <div style={{ display: "flex", flexDirection: "row", gap: space[2] }}>
              <Button grow disabled={!selected.playable} variant="outline" onClick={onPlay}>
                {playing ? "Pause" : "Play"}
              </Button>
              {!selected.processed ? (
                <Button grow variant="outline" disabled={busy || !selected.playable} onClick={onProcessed}>
                  Mark processed
                </Button>
              ) : null}
            </div>
            {selected.processed ? (
              <Toggle on={selected.room === "dj"} disabled={busy} label="DJ library" onChange={onDj} />
            ) : null}
          </SectionCard>
          <SectionCard
            compact
            title="Remove"
            description={
              trashAsk?.path === selected.path
                ? `${selected.path.split("/").at(-1)} leaves the library and is not cold-stored. You can restore it from the Trash. Muse will not permanently delete it.`
                : "Mark the file unplayable and send it to the Trash."
            }
            actions={
              trashAsk?.path === selected.path ? (
                <>
                  <Button variant="outline" disabled={busy} onClick={onCancelTrash}>
                    Keep file
                  </Button>
                  <Button variant="destructive" disabled={busy} onClick={onConfirmTrash}>
                    Move to Trash
                  </Button>
                </>
              ) : (
                <Button variant="destructive" disabled={busy} onClick={onAskTrash}>
                  Mark unplayable…
                </Button>
              )
            }
          />
          <Txt tone="secondary" size="micro" mono>
            Identity · {selected.identity.slice(0, 16)}
          </Txt>
        </>
      )}
    </div>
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
          onFocusChange={onTyping}
        />
        {pickHint ? (
          <Txt tone="tertiary" size="caption">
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
        <div style={{ display: "flex", flexDirection: "row", justifyContent: "flex-end" }}>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => browse("Choose collection folder", (collectionPath) => setDraft({ ...draft, collectionPath }))}
          >
            Browse collection
          </Button>
        </div>
        <TextField
          label="DJ library path"
          value={draft.djLibraryPath ?? session.settings.djLibraryPath ?? ""}
          placeholder="Any folder, inside or outside the vault"
          onChange={(djLibraryPath) => setDraft({ ...draft, djLibraryPath })}
          onFocusChange={onTyping}
        />
        <div style={{ display: "flex", flexDirection: "row", justifyContent: "flex-end" }}>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => browse("Choose DJ library folder", (djLibraryPath) => setDraft({ ...draft, djLibraryPath }))}
          >
            Browse DJ folder
          </Button>
        </div>
        <TextField
          label="Filename pattern"
          value={draft.filenamePattern ?? session.settings.filenamePattern}
          onChange={(filenamePattern) => setDraft({ ...draft, filenamePattern })}
          onFocusChange={onTyping}
        />
        {pickHint ? (
          <Txt tone="tertiary" size="caption">
            {pickHint}
          </Txt>
        ) : null}
      </SectionCard>
      <SectionCard
        title="Metadata system"
        description="Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs."
        actions={
          <Button disabled={busy} onClick={onAddField}>
            Add field
          </Button>
        }
      >
        {schema.length === 0 ? (
          <Txt tone="tertiary" size="body">
            No custom fields yet. Add a key and label below, then Add field.
          </Txt>
        ) : (
          schema.map((field) => (
            <div
              key={field.key}
              style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}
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
        <TextField label="Field key" value={newFieldKey} onChange={setNewFieldKey} onFocusChange={onTyping} />
        <TextField label="Field label" value={newFieldLabel} onChange={setNewFieldLabel} onFocusChange={onTyping} />
      </SectionCard>
    </Page>
  )
}
