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

import { Button } from "./components/ui/button.tsx"
import { CoverArt } from "./components/ui/cover-art.tsx"
import { EmptyState } from "./components/ui/empty-state.tsx"
import { SearchField, TextField } from "./components/ui/field.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { Page } from "./components/ui/page.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
import { covers } from "./cover-cache.ts"
import { SidebarRow } from "./components/ui/sidebar-row.tsx"
import { Toggle } from "./components/ui/toggle.tsx"
import { Txt } from "./components/ui/txt.tsx"
import { pickFolder } from "./folder-picker.ts"
import { decideTrash, requestTrashConfirm, type PendingTrash } from "./trash-confirm.ts"
import { PlayerBar } from "./player-bar.tsx"
import { player, retargetPlayback, stopIfPlaying, togglePlayback } from "./player-runtime.ts"
import { formatProgress, inboxRefreshNote, INBOX_REFRESH_MS, nextStatusAfterRefresh } from "./job-status.ts"
import { loadAppSettings, MuseSession, openSession, saveAppSettings } from "./runtime.ts"
import { color, measure, radius, SIDEBAR_WIDTH, space, stroke, TITLEBAR_CLEARANCE } from "./theme.ts"

type View = Room | "settings"

const SORTS: { id: TrackSort; label: string }[] = [
  { id: "artist", label: "Artist" },
  { id: "title", label: "Title" },
  { id: "duration", label: "Time" },
  { id: "format", label: "Format" },
  { id: "sampleRate", label: "Rate" },
  { id: "source", label: "Source" },
]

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
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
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
  const [trashAsk, setTrashAsk] = useState<PendingTrash | null>(null)
  const scrubMove = useRef<((x: number) => void) | null>(null)
  const scrubEnd = useRef<(() => void) | null>(null)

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
          setError(cause instanceof Error ? cause.message : String(cause))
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
        .catch(() => undefined)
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
      setError(cause instanceof Error ? cause.message : String(cause))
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

  useEffect(() => {
    const paths = tracks.slice(listStart, end).map((track) => track.path)
    if (selectedPath) paths.push(selectedPath)
    if (nowPlaying) paths.push(nowPlaying)
    covers.ensure(paths)
  }, [tracks, listStart, end, selectedPath, nowPlaying])

  return (
    <div
      onMouseMove={(event) => {
        if (event.x != null) scrubMove.current?.(event.x)
      }}
      onMouseUp={() => scrubEnd.current?.()}
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
        const mods = event.modifiers
        if ((mods?.cmd || mods?.ctrl) && (key === "i" || key === "\\" || key === "]")) {
          setInspector(!inspectorOpen)
          return
        }
        if (key === "space" || key === " ") {
          togglePlayback(selected?.playable ? selected.path : nowPlaying)
        } else if (key === "left") {
          const snap = player.snapshot()
          player.seek(Math.max(0, snap.positionSecs - 5))
        } else if (key === "right") {
          const snap = player.snapshot()
          const duration = snap.durationSecs || 0
          player.seek(Math.min(duration, snap.positionSecs + 5))
        } else if (key === "escape") {
          setTrashAsk(null)
        }
      }}
      style={{
        display: "flex",
        flexDirection: "row",
        height: "100%",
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
                <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
                  <Txt size="heading" weight="semibold" style={{ flexGrow: 1 }}>
                    {VIEWS.find((entry) => entry.id === view)?.label}
                  </Txt>
                  <InspectorToggle open={inspectorOpen} onToggle={() => setInspector(!inspectorOpen)} />
                </div>
                <div style={{ display: "flex", flexDirection: "row", gap: space[2], alignItems: "center" }}>
                  <SearchField
                    value={query}
                    placeholder="Search this room"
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
                <Txt tone="tertiary" size="caption">
                  Files dropped in Finder show up here. Identify to resolve keepers. Download receipts are not
                  identity.
                </Txt>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    gap: space[2],
                    alignItems: "center",
                    height: measure.controlSm,
                  }}
                >
                  {SORTS.map((entry) => {
                    const active = sortBy === entry.id
                    return (
                      <div
                        key={entry.id}
                        onClick={() => {
                          if (active) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"))
                          else {
                            setSortBy(entry.id)
                            setSortDir("asc")
                          }
                          setListStart(0)
                        }}
                        style={{
                          paddingLeft: space[3],
                          paddingRight: space[3],
                          height: measure.controlSm,
                          borderRadius: radius.sm,
                          backgroundColor: active ? color.accentSubtle : "transparent",
                          display: "flex",
                          alignItems: "center",
                          cursor: "pointer",
                        }}
                      >
                        <Txt tone={active ? "accent" : "tertiary"} size="caption" weight={active ? "semibold" : "regular"}>
                          {entry.label}
                          {active ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                        </Txt>
                      </div>
                    )
                  })}
                </div>
              </div>

              {tracks.length === 0 ? (
                <EmptyState title="Nothing in this room." detail="Drop files into inbox, or ingest a URL." />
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
                      active={track.path === selectedPath}
                      playing={track.path === nowPlaying && isPlaying}
                      coverSrc={coverFor(track.path)}
                      onClick={() => setSelectedPath(track.path)}
                      onPlay={() => track.playable && togglePlayback(track.path)}
                    />
                  ))}
                </virtual-list>
              )}
            </div>

            <Inspector
              open={inspectorOpen}
              onToggle={() => setInspector(!inspectorOpen)}
              selected={selected}
              tags={tags}
              setTags={setTags}
              fields={fields}
              setFields={setFields}
              schema={schema}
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
                  setSelectedPath(dest)
                })
              }
              onProcessed={() =>
                selected &&
                act("Marking processed", async () => {
                  const dest = await session.markProcessed(selected.path)
                  retargetPlayback(selected.path, dest)
                  setSelectedPath(dest)
                  setView("collection")
                })
              }
              onDj={(on) =>
                selected &&
                act("Moving DJ library", async () => {
                  const dest = await session.setDjLibrary(selected.path, on)
                  retargetPlayback(selected.path, dest)
                  setSelectedPath(dest)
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
                  setSelectedPath(null)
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
            }}
          />
        ) : null}

        <div
          style={{
            height: measure.status,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            paddingLeft: space[4],
            paddingRight: space[4],
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <Txt tone={error ? "text" : "tertiary"} size="micro">
            {error ?? status}
          </Txt>
        </div>
      </div>
    </div>
  )
}

function TrackRow({
  track,
  index,
  active,
  playing,
  coverSrc,
  onClick,
  onPlay,
}: {
  track: TrackRecord
  index: number
  active: boolean
  playing: boolean
  coverSrc: string | null
  onClick: () => void
  onPlay: () => void
}) {
  const title = trackTitle(track)
  const artist = trackArtistLine(track)
  const quality = formatQualityBadge(track)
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
        backgroundColor: active ? color.rowSelected : index % 2 === 1 ? color.stripe : "transparent",
        hover: { backgroundColor: active ? color.rowSelected : color.overlay },
      }}
    >
      <div
        style={{
          width: 2,
          height: measure.row,
          backgroundColor: active ? color.accent : "transparent",
          flexShrink: 0,
        }}
      />
      <div
        onClick={(event) => {
          onClick()
          if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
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
            cursor: track.playable ? "pointer" : "default",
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
          {artist ? (
            <Txt tone="tertiary" size="micro" truncate>
              {artist}
            </Txt>
          ) : null}
        </div>
        <Txt tone="tertiary" size="micro" style={{ width: measure.durationCol, flexShrink: 0 }}>
          {formatDuration(track.durationSecs)}
        </Txt>
        <QualityBadge label={quality} />
      </div>
    </div>
  )
}

function InspectorToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div
      testId={open ? "Hide metadata" : "Show metadata"}
      onClick={onToggle}
      style={{
        height: measure.control,
        paddingLeft: space[3],
        paddingRight: space[3],
        borderRadius: radius.md,
        backgroundColor: open ? color.overlayStrong : color.overlay,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        cursor: "pointer",
        hover: { backgroundColor: color.overlayStrong },
      }}
    >
      <Icon name="panel" color={open ? color.accent : color.secondary} size={16} />
      <Txt tone={open ? "accent" : "secondary"} size="body" weight="semibold">
        Metadata
      </Txt>
    </div>
  )
}

function Inspector({
  open,
  onToggle,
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
}: {
  open: boolean
  onToggle: () => void
  selected: TrackRecord | null
  tags: typeof emptyTags
  setTags: (tags: typeof emptyTags) => void
  fields: Record<string, string>
  setFields: (fields: Record<string, string>) => void
  schema: SchemaField[]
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
  if (!open) {
    return (
      <div
        style={{
          width: measure.inspectorRail,
          flexShrink: 0,
          height: "100%",
          borderWidth: stroke.hairline,
          borderColor: color.border,
          paddingTop: TITLEBAR_CLEARANCE,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: space[2],
        }}
      >
        <IconButton name="panel" label="Show metadata" tone="ghost" onClick={onToggle} />
      </div>
    )
  }

  const source = selected ? formatSource(selected.source) : ""
  const quality = selected ? formatQualityBadge(selected) : ""

  return (
    <div
      style={{
        width: measure.inspector,
        flexShrink: 0,
        height: "100%",
        borderWidth: stroke.hairline,
        borderColor: color.border,
        paddingTop: TITLEBAR_CLEARANCE,
        paddingLeft: space[4],
        paddingRight: space[4],
        overflow: "scroll",
        display: "flex",
        flexDirection: "column",
        gap: space[3],
      }}
    >
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
        <Txt size="title" weight="semibold" style={{ flexGrow: 1 }}>
          Metadata
        </Txt>
        <IconButton name="panel" label="Hide metadata" tone="active" onClick={onToggle} />
      </div>
      {!selected ? (
        <Txt tone="secondary" size="body">
          Select a track.
        </Txt>
      ) : (
        <>
          <CoverArt src={coverSrc} size={measure.cover} radius={radius.lg} />
          <div style={{ display: "flex", flexDirection: "column", gap: space[1] }}>
            <Txt size="body" weight="semibold" truncate>
              {trackTitle(selected)}
            </Txt>
            {trackArtistLine(selected) ? (
              <Txt tone="tertiary" size="caption" truncate>
                {trackArtistLine(selected)}
              </Txt>
            ) : null}
            <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2], paddingTop: space[1] }}>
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
            />
          ))}
          {schema.map((field) => (
            <TextField
              key={field.key}
              label={field.label}
              value={fields[field.key] ?? ""}
              onChange={(value) => setFields({ ...fields, [field.key]: value })}
            />
          ))}
          <TextField label="Cover file" value={coverPath} onChange={setCoverPath} placeholder="/path/to/art.jpg" />
          <Button disabled={!selected.playable} variant="outline" onClick={onPlay}>
            {playing ? "Pause" : "Play"}
          </Button>
          <Button disabled={busy} onClick={onSave}>
            Save tags
          </Button>
          {!selected.processed ? (
            <Button variant="outline" disabled={busy || !selected.playable} onClick={onProcessed}>
              Mark processed
            </Button>
          ) : (
            <Toggle
              on={selected.room === "dj"}
              disabled={busy}
              label="DJ library"
              onChange={onDj}
            />
          )}
          {trashAsk?.path === selected.path ? (
            <div style={{ display: "flex", flexDirection: "column", gap: space[2] }}>
              <Txt size="body" weight="semibold">
                Move to the Trash?
              </Txt>
              <Txt tone="secondary" size="caption">
                {selected.path.split("/").at(-1)} leaves the library and is not cold-stored. You can restore it from
                the Trash. Muse will not permanently delete it.
              </Txt>
              <Button variant="destructive" disabled={busy} onClick={onConfirmTrash}>
                Move to Trash
              </Button>
              <Button variant="outline" disabled={busy} onClick={onCancelTrash}>
                Keep file
              </Button>
            </div>
          ) : (
            <Button variant="destructive" disabled={busy} onClick={onAskTrash}>
              Mark unplayable
            </Button>
          )}
          <Txt tone="muted" size="micro">
            {selected.identity.slice(0, 16)}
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
}: {
  settings: AppSettings
  setSettings: (settings: AppSettings) => void
  onOpen: (path: string) => Promise<void>
  busy: boolean
}) {
  return (
    <Page maxWidth={560}>
      <Txt size="display" weight="bold">
        Choose a vault
      </Txt>
      <Txt tone="secondary" size="bodyLg">
        Muse is the editor and librarian. Files and folders stay yours: inbox, collection, and cold storage live in the
        vault. The DJ library folder can be any path, including one outside the vault.
      </Txt>
      <TextField
        label="Vault folder"
        value={settings.vaultPath ?? ""}
        placeholder="/Users/you/Music/Muse"
        onChange={(vaultPath) => setSettings({ ...settings, vaultPath })}
      />
      <div style={{ display: "flex", flexDirection: "row", gap: space[2] }}>
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            const path = await pickFolder("Choose Muse vault")
            if (path) setSettings({ ...settings, vaultPath: path.replace(/\/$/, "") })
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
      </div>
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
}) {
  const [draft, setDraft] = useState(settings)
  return (
    <Page>
      <Txt size="heading" weight="semibold">
        Settings
      </Txt>
      <TextField
        label="Vault"
        value={draft.vaultPath ?? session.settings.vaultPath}
        onChange={(vaultPath) => setDraft({ ...draft, vaultPath })}
      />
      <TextField
        label="Collection path"
        value={draft.collectionPath ?? session.settings.collectionPath}
        onChange={(collectionPath) => setDraft({ ...draft, collectionPath })}
      />
      <div style={{ display: "flex", flexDirection: "row", gap: space[2] }}>
        <Button
          variant="outline"
          onClick={async () => {
            const path = await pickFolder("Choose collection folder")
            if (path) setDraft({ ...draft, collectionPath: path.replace(/\/$/, "") })
          }}
        >
          Browse collection
        </Button>
      </div>
      <TextField
        label="DJ library path"
        value={draft.djLibraryPath ?? session.settings.djLibraryPath ?? ""}
        placeholder="Any folder, inside or outside the vault"
        onChange={(djLibraryPath) => setDraft({ ...draft, djLibraryPath })}
      />
      <div style={{ display: "flex", flexDirection: "row", gap: space[2] }}>
        <Button
          variant="outline"
          onClick={async () => {
            const path = await pickFolder("Choose DJ library folder")
            if (path) setDraft({ ...draft, djLibraryPath: path.replace(/\/$/, "") })
          }}
        >
          Browse DJ folder
        </Button>
      </div>
      <Txt tone="secondary" size="caption">
        The DJ library folder can sit anywhere, including outside the vault. Turning it on moves the audio file there;
        turning it off moves the file back to the collection folder. Custom metadata stays in this vault under .muse/,
        keyed by identity, not beside the audio.
      </Txt>
      <TextField
        label="Filename pattern"
        value={draft.filenamePattern ?? session.settings.filenamePattern}
        onChange={(filenamePattern) => setDraft({ ...draft, filenamePattern })}
      />
      <Button onClick={() => onSavePaths(draft)}>Save paths</Button>
      <Txt size="title" weight="semibold" style={{ paddingTop: space[3] }}>
        Metadata system
      </Txt>
      <Txt tone="secondary" size="caption">
        Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs.
      </Txt>
      {schema.length === 0 ? (
        <Txt tone="tertiary" size="body">
          No custom fields yet.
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
            <Button variant="outline" onClick={() => onRemoveField(field.key)}>
              Remove
            </Button>
          </div>
        ))
      )}
      <TextField label="Field key" value={newFieldKey} onChange={setNewFieldKey} />
      <TextField label="Field label" value={newFieldLabel} onChange={setNewFieldLabel} />
      <Button variant="outline" onClick={onAddField}>
        Add field
      </Button>
    </Page>
  )
}
