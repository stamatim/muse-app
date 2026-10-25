import { createHash } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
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

export const sidecarCandidates = (audioPath: string): string[] => {
  const folder = dirname(audioPath)
  const base = audioPath.replace(/\.[^./]+$/, "")
  const named = [".jpg", ".jpeg", ".png", ".webp"].map((ext) => `${base}${ext}`)
  return [...named, ...SIDECAR_NAMES.map((name) => join(folder, name))]
}

export const findSidecarCover = (audioPath: string): string | null => {
  for (const candidate of sidecarCandidates(audioPath)) {
    if (existsSync(candidate)) return candidate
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

export const resolveCoverFile = (audioPath: string): string | null => {
  const sidecar = findSidecarCover(audioPath)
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

/**
 * Lazy, process-wide cover lookup. Visible rows call `ensure`; results stay
 * in memory so scrolling does not re-decode tags.
 */
export class CoverStore {
  private files = new Map<string, string | null>()
  private queued = new Set<string>()
  private listeners = new Set<Listener>()
  private running = 0
  private readonly concurrency: number
  private readonly resolve: (path: string) => string | null

  constructor(
    resolve: (path: string) => string | null = resolveCoverFile,
    concurrency = 3,
  ) {
    this.resolve = resolve
    this.concurrency = concurrency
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
      if (!path || this.files.has(path) || this.queued.has(path)) continue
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

  private pump(): void {
    while (this.running < this.concurrency && this.queued.size > 0) {
      const path = this.queued.values().next().value
      if (!path) break
      this.queued.delete(path)
      this.running += 1
      queueMicrotask(() => {
        try {
          this.files.set(path, this.resolve(path))
        } catch {
          this.files.set(path, null)
        }
        this.running -= 1
        for (const listener of this.listeners) listener()
        this.pump()
      })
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
