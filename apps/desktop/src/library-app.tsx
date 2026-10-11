import { useEffect, useMemo, useState } from "react"
import { readCover, writeCover } from "@muse/identity"
import {
  formatDuration,
  formatIdentifyStatus,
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
import { EmptyState } from "./components/ui/empty-state.tsx"
import { SearchField, TextField } from "./components/ui/field.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { IconButton } from "./components/ui/icon-button.tsx"
import { Page } from "./components/ui/page.tsx"
import { QualityBadge } from "./components/ui/quality-badge.tsx"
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
  const [coverSrc, setCoverSrc] = useState<string | null>(null)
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

  useEffect(() => {
    void (async () => {
      const loaded = await loadAppSettings()
      setSettings(loaded)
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
      setCoverSrc(null)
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
    if (!selected.hasCover) {
      setCoverSrc(null)
      return
    }
    try {
      const cover = readCover(selected.path)
      if (cover) {
        setCoverSrc(`data:${cover.mime};base64,${Buffer.from(cover.bytes).toString("base64")}`)
      }
    } catch {
      setCoverSrc(null)
    }
  }, [selected?.path, selected?.hasCover])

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

  return (
    <div
      onKeyDown={(event) => {
        const key = (event.key ?? event.keyChar ?? "").toLowerCase()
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
                }}
              >
                <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: space[2] }}>
                  <Txt size="heading" weight="semibold" style={{ flexGrow: 1 }}>
                    {VIEWS.find((entry) => entry.id === view)?.label}
                  </Txt>
                  {!inspectorOpen ? (
                    <IconButton
                      name="chevronLeft"
                      label="Show metadata"
                      onClick={() => setInspectorOpen(true)}
                    />
                  ) : null}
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
                    size="sm"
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
                      size="sm"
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
                          await session.ingest(ingestUrl.trim())
                          setIngestUrl("")
                        })
                      }
                    >
                      Download
                    </Button>
                  </div>
                ) : null}
                <div style={{ display: "flex", flexDirection: "row", gap: space[2], alignItems: "center" }}>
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
                          paddingLeft: space[2],
                          paddingRight: space[2],
                          height: 22,
                          borderRadius: radius.sm,
                          backgroundColor: active ? color.accentSubtle : "transparent",
                          display: "flex",
                          alignItems: "center",
                          cursor: "pointer",
                        }}
                      >
                        <Txt tone={active ? "accent" : "tertiary"} size="micro" weight={active ? "semibold" : "regular"}>
                          {entry.label}
                          {active ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                        </Txt>
                      </div>
                    )
                  })}
                </div>
                <Txt tone="tertiary" size="caption">
                  Files dropped in Finder show up here. Identify to resolve keepers. Download receipts are not
                  identity.
                </Txt>
              </div>

              {tracks.length === 0 ? (
                <EmptyState title="Nothing in this room." detail="Drop files into inbox, or ingest a URL." />
              ) : (
                <virtual-list
                  itemCount={tracks.length}
                  windowStart={listStart}
                  estimatedItemHeight={measure.row}
                  style={{ flexGrow: 1, minHeight: 0, paddingLeft: space[3], paddingRight: space[3] }}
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
                      onClick={() => setSelectedPath(track.path)}
                      onPlay={() => track.playable && togglePlayback(track.path)}
                    />
                  ))}
                </virtual-list>
              )}
            </div>

            <Inspector
              open={inspectorOpen}
              onToggle={() => setInspectorOpen((open) => !open)}
              selected={selected}
              tags={tags}
              setTags={setTags}
              fields={fields}
              setFields={setFields}
              schema={schema}
              coverSrc={coverSrc}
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
            onPlayingPath={(path, playing) => {
              setNowPlaying(path)
              setIsPlaying(playing)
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
  onClick,
  onPlay,
}: {
  track: TrackRecord
  index: number
  active: boolean
  playing: boolean
  onClick: () => void
  onPlay: () => void
}) {
  const title = trackTitle(track)
  const artist = trackArtistLine(track)
  const quality = formatQualityBadge(track)
  return (
    <div
      style={{
        height: measure.row,
        paddingRight: space[2],
        borderRadius: radius.md,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: space[2],
        overflow: "hidden",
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
        testId={playing ? "Pause" : "Play"}
        onClick={track.playable ? onPlay : undefined}
        style={{
          width: measure.thumb,
          height: measure.thumb,
          borderRadius: radius.sm,
          backgroundColor: playing ? color.accent : color.raised,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          cursor: track.playable ? "pointer" : "default",
          opacity: track.playable ? 1 : 0.45,
          hover: track.playable ? { backgroundColor: playing ? color.accent : color.overlayStrong } : undefined,
        }}
      >
        <Icon
          name={playing ? "pause" : "play"}
          color={playing ? color.onAccent : color.secondary}
          size={12}
        />
      </div>
      <div
        onClick={(event) => {
          onClick()
          if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
        }}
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
      <Txt tone="tertiary" size="micro" style={{ width: 40, flexShrink: 0 }}>
        {formatDuration(track.durationSecs)}
      </Txt>
      <QualityBadge label={quality} />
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
        <IconButton name="chevronLeft" label="Show metadata" onClick={onToggle} />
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
        <IconButton name="chevronRight" label="Hide metadata" onClick={onToggle} />
      </div>
      {!selected ? (
        <Txt tone="secondary" size="body">
          Select a track.
        </Txt>
      ) : (
        <>
          {coverSrc ? (
            <img
              src={coverSrc}
              objectFit="cover"
              style={{ width: measure.cover, height: measure.cover, borderRadius: radius.lg }}
            />
          ) : (
            <div
              style={{
                width: measure.cover,
                height: measure.cover,
                borderRadius: radius.lg,
                backgroundColor: color.raised,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Txt tone="muted" size="micro">
                No cover
              </Txt>
            </div>
          )}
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
            <Button size="sm" variant="outline" onClick={() => onRemoveField(field.key)}>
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
