export type Room = "inbox" | "collection" | "dj" | "cold"

export type TrackSort =
  | "artist"
  | "title"
  | "album"
  | "duration"
  | "bpm"
  | "key"
  | "format"
  | "sampleRate"
  | "source"
  | "path"

export type TrackQuery = {
  search?: string
  sortBy?: TrackSort
  sortDir?: "asc" | "desc"
}

export type RoomView = Room | "settings"

export type AudioTags = {
  title?: string | null
  artist?: string | null
  albumArtist?: string | null
  album?: string | null
  date?: string | null
  trackNumber?: string | null
  genres?: string | null
  remixer?: string | null
  label?: string | null
  isrc?: string | null
  catalogNumber?: string | null
  /** Raw TBPM / Vorbis BPM / MP4 tmpo text. Not written back. */
  bpm?: string | null
  /** Raw TKEY / INITIALKEY / key atom text. Not written back. */
  key?: string | null
  /** Addresses a downloader left in the file, such as where the audio came from. Not written back. */
  links?: readonly string[]
  hasCover: boolean
}

export type ProbeResult = {
  playable: boolean
  unplayableReason?: string | null
  pcmSha256?: string | null
  fingerprint: number[]
  identityHint: string
  format: string
  codec: string
  sampleRate: number
  channels: number
  bitsPerSample: number
  durationSecs: number
  tags: AudioTags
}

export type ProbeSnapshot = ProbeResult & { path: string }

export type SchemaFieldKind = "string" | "number" | "boolean"

export type SchemaField = {
  key: string
  label: string
  kind: SchemaFieldKind
}

export type MuseSchema = {
  fields: SchemaField[]
}

export type Acquired = {
  /** `ytdlp` is only read from vaults made before v1 (ADR-0016); nothing writes it now. */
  kind: "ytdlp" | "manual" | "unknown"
  receipt?: string | null
  url?: string | null
}

export type WorkRecord = {
  identity: string
  fingerprint: number[]
  pcmSha256?: string | null
  processed: boolean
  acquired?: Acquired | null
  fields: Record<string, string>
  /** Source by format. Written by `rememberSource`. */
  sources?: Record<string, string>
}

export type TrackRecord = {
  identity: string
  path: string
  format: string
  room: Room
  processed: boolean
  keeper: boolean
  playable: boolean
  unplayableReason?: string | null
  title?: string | null
  artist?: string | null
  albumArtist?: string | null
  album?: string | null
  date?: string | null
  trackNumber?: string | null
  genres?: string | null
  remixer?: string | null
  label?: string | null
  hasCover: boolean
  /** Resolved BPM from tags or a user edit. */
  bpm?: number | null
  /** Canonical Camelot key (`8A`) from tags or a user edit. */
  musicalKey?: string | null
  /** When true, a rescan must not replace `bpm` with the file tag. */
  bpmUserEdited?: boolean
  /** When true, a rescan must not replace `musicalKey` with the file tag. */
  keyUserEdited?: boolean
  receipt?: string | null
  source?: string | null
  durationSecs: number
  sampleRate: number
  channels: number
  bitsPerSample: number
  codec: string
  fingerprint: number[]
  pcmSha256?: string | null
  fields: Record<string, string>
  mtimeMs: number
  size: number
}

export type AppSettings = {
  vaultPath?: string | null
  collectionPath?: string | null
  inboxPath?: string | null
  coldStoragePath?: string | null
  djLibraryPath?: string | null
  filenamePattern?: string | null
  /** Remember the metadata inspector open/closed across launches. */
  inspectorOpen?: boolean | null
  /** Sidebar width in px. Clamped on load. */
  sidebarWidth?: number | null
  /** Inspector width in px. Clamped on load. */
  inspectorWidth?: number | null
  /** Playback tempo, 0.5–2. Pitch follows the rate (no time-stretch). */
  playbackSpeed?: number | null
  /** Linear output volume, 0–1. */
  volume?: number | null
  /** When true, output is silent and `volume` is the unmute restore level. */
  muted?: boolean | null
  /** Track-list / inspector key spelling. Default Camelot (`8A`). */
  keyNotation?: "camelot" | "musical" | null
  /**
   * Legacy in-file play queue. New writes go to queue.json beside settings.json.
   * Still accepted on load when the sidecar is missing.
   */
  queue?: {
    current?: string | null
    ahead?: string[] | null
    next?: string[] | null
    queued?: string[] | null
    context?: string[] | null
    history?: string[] | null
    shuffle?: boolean | null
    repeat?: "off" | "all" | "one" | null
    seed?: number | null
  } | null
}

export type ResolvedSettings = {
  vaultPath: string
  inboxPath: string
  collectionPath: string
  coldStoragePath: string
  /** Same-format losers live here. Not a library room; recoverable in Finder. */
  duplicatesPath: string
  djLibraryPath: string | null
  filenamePattern: string
  museDir: string
  worksDir: string
  schemaPath: string
  cachePath: string
}

export type MetadataInput = {
  tags: AudioTags
  fields: Record<string, string>
  cover?: { mime: string; bytes: Uint8Array } | null
}

export type NearMissMatch = {
  path: string
  candidate: string
  similarity: number
}

export type IdentityReport = {
  identified: string[]
  unplayable: string[]
  rejectedSameFormat: string[]
  demotedToCold: string[]
  nearMisses: NearMissMatch[]
  notes: string[]
}

/** Result of an incremental cache sync or an explicit full rebuild. */
export type IndexSyncReport = {
  mode: "incremental" | "rebuild"
  added: number
  updated: number
  removed: number
  unchanged: number
  probed: number
}

export const AUDIO_EXTENSIONS = new Set([
  "wav",
  "aiff",
  "aif",
  "flac",
  "mp3",
  "m4a",
  "mp4",
  "aac",
  "ogg",
  "opus",
  "wv",
  "aifc",
])

export const DEFAULT_FILENAME_PATTERN = "{artist} - {title}"
