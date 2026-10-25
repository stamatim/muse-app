import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { access } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { isAudioFile } from "@muse/domain"
import { readCover } from "@muse/identity"

/** Sidecar names DJ tools and rippers drop next to a file or in the folder. */
export const SIDECAR_NAMES = [
  "cover.jpg",
  "cover.jpeg",
  "cover.png",
  "cover.webp",
  "folder.jpg",
  "folder.jpeg",
  "folder.png",
  "AlbumArt.jpg",
  "albumart.jpg",
  "front.jpg",
  "artwork.jpg",
] as const

/** Flat dump folders. A single folder.jpg here must not become every file's cover. */
export const DUMP_FOLDER_NAMES = new Set([
  "inbox",
  "downloads",
  "download",
  "music",
  "tracks",
  "audio",
  "collection",
  "cold storage",
  "duplicates",
  "dj",
  "dj library",
])

/** Albums are a handful of tracks; a dump folder is not. */
export const ALBUM_TRACK_LIMIT = 30

export const COVER_CACHE_LIMIT = 256

export const namedSidecarCandidates = (audioPath: string): string[] => {
  const base = audioPath.replace(/\.[^./]+$/, "")
  return [".jpg", ".jpeg", ".png", ".webp"].map((ext) => `${base}${ext}`)
}

export const folderArtCandidates = (folder: string): string[] =>
  SIDECAR_NAMES.map((name) => join(folder, name))

export const sidecarCandidates = (audioPath: string): string[] => {
  const folder = dirname(audioPath)
  return [...namedSidecarCandidates(audioPath), ...folderArtCandidates(folder)]
}

export const folderLooksLikeAlbum = (folder: string, names?: readonly string[]): boolean => {
  if (DUMP_FOLDER_NAMES.has(basename(folder).toLowerCase())) return false
  let entries: readonly string[]
  try {
    entries = names ?? readdirSync(folder)
  } catch {
    return false
  }
  const audioCount = entries.filter((name) => isAudioFile(name)).length
  return audioCount > 0 && audioCount <= ALBUM_TRACK_LIMIT
}

const firstExisting = (candidates: readonly string[], exists: (path: string) => boolean): string | null => {
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate
  }
  return null
}

const pickSidecar = (
  audioPath: string,
  exists: (path: string) => boolean,
  names?: readonly string[],
): string | null => {
  const named = firstExisting(namedSidecarCandidates(audioPath), exists)
  if (named) return named
  const folder = dirname(audioPath)
  if (!folderLooksLikeAlbum(folder, names)) return null
  return firstExisting(folderArtCandidates(folder), exists)
}

export const findSidecarCover = (audioPath: string, names?: readonly string[]): string | null =>
  pickSidecar(audioPath, existsSync, names)

const fileExists = async (path: string): Promise<boolean> => {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export const findSidecarCoverAsync = async (audioPath: string): Promise<string | null> => {
  for (const candidate of namedSidecarCandidates(audioPath)) {
    if (await fileExists(candidate)) return candidate
  }
  const folder = dirname(audioPath)
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return null
  }
  if (!folderLooksLikeAlbum(folder, names)) return null
  for (const candidate of folderArtCandidates(folder)) {
    if (await fileExists(candidate)) return candidate
  }
  return null
}

export const coverCacheDir = (): string => {
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Caches", "Muse", "covers")
  }
  const base = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache")
  return join(base, "muse", "covers")
}

const extForMime = (mime: string): string => {
  if (mime.includes("png")) return "png"
  if (mime.includes("webp")) return "webp"
  if (mime.includes("gif")) return "gif"
  return "jpg"
}

/**
 * gpuix `<img src>` loads a filesystem path (or SVG data URLs), not JPEG/PNG
 * `data:` URIs. Embedded pictures are therefore written once to a cache file.
 */
export const materializeEmbeddedCover = (
  audioPath: string,
  cover: { mime: string; bytes: Uint8Array },
  cacheDir = coverCacheDir(),
): string => {
  const digest = createHash("sha1").update(audioPath).update(cover.bytes).digest("hex").slice(0, 16)
  const dest = join(cacheDir, `${digest}.${extForMime(cover.mime)}`)
  if (!existsSync(dest)) {
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(dest, cover.bytes)
  }
  return dest
}

export const resolveCoverFile = async (audioPath: string): Promise<string | null> => {
  const sidecar = await findSidecarCoverAsync(audioPath)
  if (sidecar) return sidecar
  try {
    const embedded = readCover(audioPath)
    if (embedded?.bytes?.length) return materializeEmbeddedCover(audioPath, embedded)
  } catch {
    return null
  }
  return null
}

type Listener = () => void

type FrameHost = typeof globalThis & {
  requestAnimationFrame?: (callback: () => void) => number
}

const scheduleFrame = (fn: () => void): void => {
  const raf = (globalThis as FrameHost).requestAnimationFrame
  if (typeof raf === "function") {
    raf(() => fn())
    return
  }
  setTimeout(fn, 16)
}

/**
 * Lazy, process-wide cover lookup. Visible rows call `ensure`; results stay
 * in a bounded LRU so scrolling does not re-decode tags or grow forever.
 */
export class CoverStore {
  private files = new Map<string, string | null>()
  private queued = new Set<string>()
  private listeners = new Set<Listener>()
  private running = 0
  private notifyScheduled = false
  private readonly concurrency: number
  private readonly maxSize: number
  private readonly resolve: (path: string) => string | null | Promise<string | null>

  constructor(
    resolve: (path: string) => string | null | Promise<string | null> = resolveCoverFile,
    concurrency = 3,
    maxSize = COVER_CACHE_LIMIT,
  ) {
    this.resolve = resolve
    this.concurrency = concurrency
    this.maxSize = maxSize
  }

  peek(path: string): string | null | undefined {
    return this.files.get(path)
  }

  /** Drop a cached lookup so the next `ensure` re-reads the file. */
  evict(path: string): void {
    if (!path) return
    this.files.delete(path)
    this.queued.delete(path)
    for (const listener of this.listeners) listener()
  }

  ensure(paths: string[]): void {
    for (const path of paths) {
      if (!path) continue
      if (this.files.has(path)) {
        const value = this.files.get(path) ?? null
        this.files.delete(path)
        this.files.set(path, value)
        continue
      }
      if (this.queued.has(path)) continue
      this.queued.add(path)
    }
    this.pump()
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private remember(path: string, value: string | null): void {
    this.files.delete(path)
    this.files.set(path, value)
    while (this.files.size > this.maxSize) {
      const oldest = this.files.keys().next().value
      if (!oldest) break
      this.files.delete(oldest)
    }
  }

  private scheduleNotify(): void {
    if (this.notifyScheduled) return
    this.notifyScheduled = true
    scheduleFrame(() => {
      this.notifyScheduled = false
      for (const listener of this.listeners) listener()
    })
  }

  private async load(path: string): Promise<void> {
    try {
      this.remember(path, await this.resolve(path))
    } catch {
      this.remember(path, null)
    } finally {
      this.running -= 1
      this.scheduleNotify()
      this.pump()
    }
  }

  private pump(): void {
    while (this.running < this.concurrency && this.queued.size > 0) {
      const path = this.queued.values().next().value
      if (!path) break
      this.queued.delete(path)
      this.running += 1
      void this.load(path)
    }
  }
}

export const covers = new CoverStore()

/** Tests and long-running tools can point at a throwaway cache. */
export const resetCoverCacheDirForTests = (): string => {
  const dir = join(tmpdir(), `muse-covers-${Math.random().toString(16).slice(2)}`)
  mkdirSync(dir, { recursive: true })
  return dir
}
