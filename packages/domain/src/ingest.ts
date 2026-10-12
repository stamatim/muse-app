import { Context, Effect, Layer } from "effect"
import { existsSync, readFileSync, renameSync } from "node:fs"
import { dirname, extname, join } from "node:path"

import { IngestFailed, YtDlpMissing } from "./errors.ts"
import { JobCancelled } from "./job-control.ts"

export type DownloadResult = {
  path: string
  receipt: string
  url: string
}

export type CoverAttachResult = {
  embedded: boolean
  sidecar: string | null
  note: string
}

export class Downloader extends Context.Tag("Downloader")<
  Downloader,
  {
    downloadToInbox(
      url: string,
      inboxPath: string,
      signal?: AbortSignal,
    ): Effect.Effect<DownloadResult, YtDlpMissing | IngestFailed | JobCancelled>
  }
>() {}

export const bundledResource = (
  kind: "bin" | "native",
  name: string,
  execPath = process.execPath,
): string => join(dirname(execPath), "..", "Resources", kind, name)

type ToolLookup = {
  env?: NodeJS.Dict<string>
  execPath?: string
  standalone?: boolean
  which?: (command: string) => string | null
}

const findTool = (name: string, envKey: string, opts?: ToolLookup): string | null => {
  const env = opts?.env ?? process.env
  const execPath = opts?.execPath ?? process.execPath
  const standalone =
    opts?.standalone ?? (typeof Bun !== "undefined" && Boolean(Bun.isStandaloneExecutable))
  const which = opts?.which ?? ((command: string) => Bun.which(command) ?? null)

  const override = env[envKey]
  if (override && existsSync(override)) return override
  if (standalone) {
    const bundled = bundledResource("bin", name, execPath)
    if (existsSync(bundled)) return bundled
  }
  return which(name)
}

export const findYtDlp = (opts?: ToolLookup): string | null => findTool("yt-dlp", "MUSE_YT_DLP", opts)

/** Optional. Used only to convert WebP/AVIF thumbnails to JPEG before embedding. */
export const findFfmpeg = (opts?: ToolLookup): string | null => findTool("ffmpeg", "MUSE_FFMPEG", opts)

export const THUMBNAIL_EXTS = [".jpg", ".jpeg", ".png", ".webp"] as const

export const EMBEDDABLE_COVER_MIMES = new Set(["image/jpeg", "image/png", "image/gif"])

export const COVER_NOTE_NONE = "No cover art from this URL"
export const COVER_NOTE_EMBEDDED = "Cover art embedded"
export const COVER_NOTE_SIDECAR = "Cover saved beside the file"
export const COVER_NOTE_WEBP_NEEDS_FFMPEG =
  "Cover saved as WebP beside the file · install ffmpeg to embed it"
export const COVER_NOTE_CONVERT_FAILED =
  "Cover saved as WebP beside the file · ffmpeg could not convert it"
export const COVER_NOTE_EMBED_FAILED = "Cover saved beside the file · could not embed it"

export const mimeForCoverFile = (path: string): string | null => {
  switch (extname(path).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg"
    case ".png":
      return "image/png"
    case ".gif":
      return "image/gif"
    case ".webp":
      return "image/webp"
    default:
      return null
  }
}

export const audioStem = (audioPath: string): string => audioPath.replace(/\.[^./]+$/, "")

export const thumbnailCandidates = (audioPath: string): string[] =>
  THUMBNAIL_EXTS.map((ext) => `${audioStem(audioPath)}${ext}`)

export const findDownloadedThumbnail = (
  audioPath: string,
  exists: (path: string) => boolean = existsSync,
): string | null => {
  for (const candidate of thumbnailCandidates(audioPath)) {
    if (exists(candidate)) return candidate
  }
  return null
}

export const relocateSidecar = (
  fromAudio: string,
  toAudio: string,
  io?: {
    exists?: (path: string) => boolean
    rename?: (from: string, to: string) => void
  },
): string | null => {
  const exists = io?.exists ?? existsSync
  if (fromAudio === toAudio) return findDownloadedThumbnail(toAudio, exists)
  const rename = io?.rename ?? renameSync
  const from = findDownloadedThumbnail(fromAudio, exists)
  if (!from) return findDownloadedThumbnail(toAudio, exists)
  const dest = `${audioStem(toAudio)}${extname(from)}`
  if (from !== dest && exists(from) && !exists(dest)) rename(from, dest)
  return exists(dest) ? dest : from
}

export type CoverPlan =
  | { kind: "none"; note: string }
  | { kind: "sidecar-only"; sidecar: string; note: string }
  | { kind: "embed"; sidecar: string; mime: string; needsConvert: boolean; note: string }

export const planCoverAttach = (
  audioPath: string,
  opts?: { ffmpeg?: string | null; thumbnail?: string | null },
): CoverPlan => {
  const thumb = opts && "thumbnail" in opts ? (opts.thumbnail ?? null) : findDownloadedThumbnail(audioPath)
  if (!thumb) return { kind: "none", note: COVER_NOTE_NONE }
  const mime = mimeForCoverFile(thumb)
  if (mime && EMBEDDABLE_COVER_MIMES.has(mime)) {
    return { kind: "embed", sidecar: thumb, mime, needsConvert: false, note: COVER_NOTE_EMBEDDED }
  }
  if (mime === "image/webp" && opts?.ffmpeg) {
    return { kind: "embed", sidecar: thumb, mime: "image/jpeg", needsConvert: true, note: COVER_NOTE_EMBEDDED }
  }
  if (mime === "image/webp") {
    return { kind: "sidecar-only", sidecar: thumb, note: COVER_NOTE_WEBP_NEEDS_FFMPEG }
  }
  return { kind: "sidecar-only", sidecar: thumb, note: COVER_NOTE_SIDECAR }
}

/**
 * yt-dlp argv. Always write a same-stem thumbnail so Muse can embed it (or
 * keep it as a sidecar). Do not pass `--embed-thumbnail` / `--convert-thumbnails`
 * here: those fail the whole download when ffmpeg, mutagen, or AtomicParsley
 * is missing. Muse embeds JPEG/PNG itself after the file lands.
 */
export const buildYtDlpArgs = (input: { url: string; output: string }): string[] => [
  "--no-playlist",
  "--no-overwrites",
  "-o",
  input.output,
  "--write-thumbnail",
  "--print",
  "after_move:%(filepath)s",
  "--print",
  "after_move:%(extractor)s:%(id)s",
  input.url,
]

export const convertImageToJpeg = async (
  ffmpeg: string,
  input: string,
  output: string,
): Promise<boolean> => {
  const proc = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", input, output], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const code = await proc.exited
  return code === 0 && existsSync(output)
}

export const attachDownloadedCover = async (
  audioPath: string,
  opts?: {
    ffmpeg?: string | null
    writeCover?: (path: string, mime: string, bytes: Uint8Array) => Promise<void> | void
    convert?: (ffmpeg: string, input: string, output: string) => Promise<boolean>
    readFile?: (path: string) => Uint8Array
  },
): Promise<CoverAttachResult> => {
  const ffmpeg = opts?.ffmpeg === undefined ? findFfmpeg() : opts.ffmpeg
  const plan = planCoverAttach(audioPath, { ffmpeg })
  if (plan.kind === "none") return { embedded: false, sidecar: null, note: plan.note }
  if (plan.kind === "sidecar-only") return { embedded: false, sidecar: plan.sidecar, note: plan.note }

  let file = plan.sidecar
  let mime = plan.mime
  if (plan.needsConvert) {
    if (!ffmpeg) {
      return { embedded: false, sidecar: plan.sidecar, note: COVER_NOTE_WEBP_NEEDS_FFMPEG }
    }
    const dest = `${audioStem(audioPath)}.jpg`
    const convert = opts?.convert ?? convertImageToJpeg
    const ok = await convert(ffmpeg, plan.sidecar, dest)
    if (!ok) {
      return { embedded: false, sidecar: plan.sidecar, note: COVER_NOTE_CONVERT_FAILED }
    }
    file = dest
    mime = "image/jpeg"
  }

  if (!opts?.writeCover) return { embedded: false, sidecar: file, note: COVER_NOTE_SIDECAR }

  try {
    const bytes = (opts.readFile ?? ((path) => new Uint8Array(readFileSync(path))))(file)
    await opts.writeCover(audioPath, mime, bytes)
    return { embedded: true, sidecar: file, note: COVER_NOTE_EMBEDDED }
  } catch {
    return { embedded: false, sidecar: file, note: COVER_NOTE_EMBED_FAILED }
  }
}

export const survivingIngestPath = (
  result: { path?: string; keeper?: string; kept?: string },
  fallback: string,
): string => result.path || result.keeper || result.kept || fallback

export const formatIngestStatus = (result: { coverNote?: string | null }): string => {
  const cover = result.coverNote?.trim()
  return cover ? `Downloaded · ${cover}` : "Downloaded"
}

export const YtDlpLive = Layer.succeed(Downloader, {
  downloadToInbox: (url, inboxPath, signal) =>
    Effect.tryPromise({
      try: async () => {
        if (signal?.aborted) throw new JobCancelled({ job: "Download" })
        const binary = findYtDlp()
        if (!binary) {
          throw new YtDlpMissing()
        }
        const output = `${inboxPath}/%(title).200B.%(ext)s`
        const proc = Bun.spawn([binary, ...buildYtDlpArgs({ url, output })], {
          stdout: "pipe",
          stderr: "pipe",
        })
        const onAbort = () => {
          try {
            proc.kill()
          } catch {
            // Already exited.
          }
        }
        signal?.addEventListener("abort", onAbort, { once: true })
        const [stdout, stderr, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        signal?.removeEventListener("abort", onAbort)
        if (signal?.aborted) {
          throw new JobCancelled({ job: "Download" })
        }
        if (code !== 0) {
          throw new IngestFailed({ url, cause: stderr.trim() || `yt-dlp exited ${code}` })
        }
        const lines = stdout
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
        const path = lines[0]
        const receipt = lines[1] ?? ""
        if (!path) {
          throw new IngestFailed({ url, cause: "yt-dlp printed no filepath" })
        }
        return { path, receipt, url }
      },
      catch: (cause) => {
        if (cause instanceof YtDlpMissing || cause instanceof IngestFailed || cause instanceof JobCancelled) {
          return cause
        }
        return new IngestFailed({ url, cause: cause instanceof Error ? cause.message : String(cause) })
      },
    }),
})
