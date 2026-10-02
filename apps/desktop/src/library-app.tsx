import { useEffect, useMemo, useState } from "react"
import { readCover, writeCover } from "@muse/identity"
import type { AppSettings, Room, SchemaField, TrackRecord } from "@muse/domain"

import { Button } from "./components/ui/button.tsx"
import { TextField } from "./components/ui/field.tsx"
import { Icon } from "./components/ui/icon.tsx"
import { SidebarRow } from "./components/ui/sidebar-row.tsx"
import { Toggle } from "./components/ui/toggle.tsx"
import { pickFolder } from "./folder-picker.ts"
import { decideTrash, requestTrashConfirm, type PendingTrash } from "./trash-confirm.ts"
import { PlayerBar } from "./player-bar.tsx"
import { player, retargetPlayback, stopIfPlaying, togglePlayback } from "./player-runtime.ts"
import { loadAppSettings, MuseSession, openSession, saveAppSettings } from "./runtime.ts"
import { C, FONT, SIDEBAR_WIDTH, TITLEBAR_CLEARANCE } from "./theme.ts"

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
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const [listStart, setListStart] = useState(0)
  const [nowPlaying, setNowPlaying] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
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
    const all = session.tracks(view)
    const needle = query.trim().toLowerCase()
    if (!needle) return all
    return all.filter((track) =>
      [track.title, track.artist, track.album, track.path].some((value) =>
        value?.toLowerCase().includes(needle),
      ),
    )
  }, [session, view, query, tick])

  const selected = tracks.find((track) => track.path === selectedPath) ?? null
  const allTracks = useMemo(() => {
    void tick
    if (!session) return []
    return [
      ...session.tracks("inbox"),
      ...session.tracks("collection"),
      ...session.tracks("dj"),
      ...session.tracks("cold"),
    ]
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

  const counts = {
    inbox: session?.tracks("inbox").length ?? 0,
    collection: session?.tracks("collection").length ?? 0,
    dj: session?.tracks("dj").length ?? 0,
    cold: session?.tracks("cold").length ?? 0,
  }

  const act = async (label: string, run: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setStatus(label)
    try {
      await run()
      setTick((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
      setStatus("Ready")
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
        backgroundColor: C.canvas,
      }}
      tabIndex={0}
      autoFocus
    >
      <div
        style={{
          width: SIDEBAR_WIDTH,
          flexShrink: 0,
          height: "100%",
          backgroundColor: C.sidebar,
          paddingTop: TITLEBAR_CLEARANCE,
          paddingLeft: 12,
          paddingRight: 12,
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <text style={{ color: C.text, fontSize: 18, fontFamily: FONT, fontWeight: 700, paddingLeft: 8 }}>
          Muse
        </text>
        <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT, paddingLeft: 8, paddingBottom: 8 }}>
          Workshop before the booth
        </text>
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
      <div style={{ width: 1, height: "100%", backgroundColor: C.sidebarBorder, flexShrink: 0 }} />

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
                  paddingLeft: 20,
                  paddingRight: 16,
                  paddingBottom: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <text style={{ color: C.text, fontSize: 20, fontFamily: FONT, fontWeight: 650 }}>
                  {VIEWS.find((entry) => entry.id === view)?.label}
                </text>
                <div style={{ display: "flex", flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <div
                    style={{
                      flexGrow: 1,
                      height: 32,
                      paddingLeft: 10,
                      borderRadius: 16,
                      backgroundColor: C.raised,
                      borderWidth: 1,
                      borderColor: C.border,
                      display: "flex",
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Icon name="search" color={C.tertiary} />
                    <input
                      value={query}
                      placeholder="Search this room"
                      onChange={(event) => setQuery(event.value ?? "")}
                      theme={{ caret: C.accent }}
                      style={{ flexGrow: 1, minWidth: 0, fontSize: 13, fontFamily: FONT, color: C.text }}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => act("Rebuilding index", () => session.rebuild().then(() => undefined))}
                  >
                    Rebuild
                  </Button>
                  {view === "inbox" ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        act("Identifying inbox", async () => {
                          const report = await session.identifyInbox()
                          setStatus(
                            `Identified ${report.identified.length} · unplayable ${report.unplayable.length} · cold ${report.demotedToCold.length}`,
                          )
                        })
                      }
                    >
                      Identify
                    </Button>
                  ) : null}
                </div>
                {view === "inbox" ? (
                  <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
                    <div style={{ flexGrow: 1 }}>
                      <TextField
                        label="Ingest URL"
                        value={ingestUrl}
                        placeholder="yt-dlp / SoundCloud URL"
                        onChange={setIngestUrl}
                      />
                    </div>
                    <div style={{ paddingTop: 18 }}>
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
                  </div>
                ) : null}
                <text style={{ color: C.tertiary, fontSize: 12, fontFamily: FONT }}>
                  Drop files into inbox in Finder, then Identify. Download receipts are not identity.
                </text>
              </div>

              {tracks.length === 0 ? (
                <div style={{ flexGrow: 1, paddingLeft: 20, paddingTop: 40 }}>
                  <text style={{ color: C.secondary, fontSize: 14, fontFamily: FONT }}>Nothing in this room.</text>
                </div>
              ) : (
                <virtual-list
                  itemCount={tracks.length}
                  windowStart={listStart}
                  estimatedItemHeight={48}
                  style={{ flexGrow: 1, minHeight: 0, paddingLeft: 12, paddingRight: 12 }}
                  onVisibleRange={(event) =>
                    setListStart(Math.max(0, Math.floor(event.startIndex ?? 0) - WINDOW / 4))
                  }
                >
                  {tracks.slice(listStart, end).map((track) => (
                    <TrackRow
                      key={track.path}
                      track={track}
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
            height: 28,
            borderWidth: 1,
            borderColor: C.border,
            paddingLeft: 16,
            paddingRight: 16,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <text style={{ color: error ? C.danger : C.tertiary, fontSize: 11, fontFamily: FONT }}>
            {error ?? status}
          </text>
        </div>
      </div>
    </div>
  )
}

function TrackRow({
  track,
  active,
  playing,
  onClick,
  onPlay,
}: {
  track: TrackRecord
  active: boolean
  playing: boolean
  onClick: () => void
  onPlay: () => void
}) {
  const title = track.title?.trim() || track.path.split("/").at(-1) || "Untitled"
  const artist = track.artist?.trim() || "Unknown artist"
  return (
    <div
      style={{
        height: 48,
        paddingLeft: 10,
        paddingRight: 10,
        borderRadius: 9,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: active ? C.accentDim : "transparent",
        hover: { backgroundColor: active ? C.accentDim : C.overlay },
      }}
    >
      <div
        onClick={track.playable ? onPlay : undefined}
        style={{
          width: 28,
          height: 28,
          borderRadius: 14,
          backgroundColor: playing ? C.accent : C.overlay,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: track.playable ? 1 : 0.35,
          cursor: track.playable ? "pointer" : "default",
        }}
      >
        <Icon name={playing ? "pause" : "play"} color={playing ? C.onAccent : C.secondary} size={12} />
      </div>
      <div
        onClick={(event) => {
          onClick()
          if ((event.clickCount ?? 1) >= 2 && track.playable) onPlay()
        }}
        style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}
      >
        <text style={{ color: playing ? C.accent : C.text, fontSize: 13, fontFamily: FONT }}>{title}</text>
        <text style={{ color: C.tertiary, fontSize: 11, fontFamily: FONT }}>
          {artist}
          {track.playable ? "" : " · unplayable"}
          {track.room === "dj" ? " · DJ" : ""}
          {track.processed ? "" : " · inbox"}
        </text>
      </div>
    </div>
  )
}

function Inspector({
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
  return (
    <div
      style={{
        width: 320,
        flexShrink: 0,
        height: "100%",
        borderWidth: 1,
        borderColor: C.border,
        paddingTop: TITLEBAR_CLEARANCE,
        paddingLeft: 16,
        paddingRight: 16,
        overflow: "scroll",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <text style={{ color: C.text, fontSize: 15, fontFamily: FONT, fontWeight: 650 }}>Metadata</text>
      {!selected ? (
        <text style={{ color: C.secondary, fontSize: 13, fontFamily: FONT }}>Select a track.</text>
      ) : (
        <>
          {coverSrc ? (
            <img src={coverSrc} objectFit="cover" style={{ width: 120, height: 120, borderRadius: 10 }} />
          ) : (
            <div
              style={{
                width: 120,
                height: 120,
                borderRadius: 10,
                backgroundColor: C.raised,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <text style={{ color: C.ghost, fontSize: 11, fontFamily: FONT }}>No cover</text>
            </div>
          )}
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
          <Button disabled={busy || !selected.playable} variant="outline" onClick={onPlay}>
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
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <text style={{ color: C.text, fontSize: 13, fontFamily: FONT, fontWeight: 650 }}>
                Move to the Trash?
              </text>
              <text style={{ color: C.secondary, fontSize: 12, fontFamily: FONT }}>
                {selected.path.split("/").at(-1)} leaves the library and is not cold-stored. You can restore it from
                the Trash. Muse will not permanently delete it.
              </text>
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
          <text style={{ color: C.ghost, fontSize: 11, fontFamily: FONT }}>
            {selected.identity.slice(0, 16)} · {selected.format}
          </text>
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
    <div
      style={{
        flexGrow: 1,
        paddingTop: TITLEBAR_CLEARANCE + 24,
        paddingLeft: 40,
        paddingRight: 40,
        display: "flex",
        flexDirection: "column",
        gap: 14,
        maxWidth: 560,
      }}
    >
      <text style={{ color: C.text, fontSize: 28, fontFamily: FONT, fontWeight: 700 }}>Choose a vault</text>
      <text style={{ color: C.secondary, fontSize: 14, fontFamily: FONT }}>
        Muse is the editor and librarian. Files and folders stay yours: inbox, collection, and cold storage live in the
        vault. The DJ library folder can be any path, including one outside the vault.
      </text>
      <TextField
        label="Vault folder"
        value={settings.vaultPath ?? ""}
        placeholder="/Users/you/Music/Muse"
        onChange={(vaultPath) => setSettings({ ...settings, vaultPath })}
      />
      <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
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
    </div>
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
    <div
      style={{
        flexGrow: 1,
        overflow: "scroll",
        paddingTop: TITLEBAR_CLEARANCE,
        paddingLeft: 28,
        paddingRight: 28,
        paddingBottom: 28,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        maxWidth: 640,
      }}
    >
      <text style={{ color: C.text, fontSize: 20, fontFamily: FONT, fontWeight: 650 }}>Settings</text>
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
      <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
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
      <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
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
      <text style={{ color: C.secondary, fontSize: 12, fontFamily: FONT }}>
        The DJ library folder can sit anywhere, including outside the vault. Turning it on moves the audio file there;
        turning it off moves the file back to the collection folder. Custom metadata stays in this vault under .muse/,
        keyed by identity, not beside the audio.
      </text>
      <TextField
        label="Filename pattern"
        value={draft.filenamePattern ?? session.settings.filenamePattern}
        onChange={(filenamePattern) => setDraft({ ...draft, filenamePattern })}
      />
      <Button onClick={() => onSavePaths(draft)}>Save paths</Button>
      <text style={{ color: C.text, fontSize: 15, fontFamily: FONT, fontWeight: 650, paddingTop: 12 }}>
        Metadata system
      </text>
      <text style={{ color: C.secondary, fontSize: 12, fontFamily: FONT }}>
        Empty by default. Fields live in the vault under .muse/, keyed by acoustic identity — not beside the wavs.
      </text>
      {schema.length === 0 ? (
        <text style={{ color: C.tertiary, fontSize: 13, fontFamily: FONT }}>No custom fields yet.</text>
      ) : (
        schema.map((field) => (
          <div
            key={field.key}
            style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <text style={{ color: C.text, fontSize: 13, fontFamily: FONT, flexGrow: 1 }}>
              {field.label} ({field.key})
            </text>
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
    </div>
  )
}
