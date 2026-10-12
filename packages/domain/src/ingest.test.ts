import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { describe, expect, test } from "bun:test"

import {
  attachDownloadedCover,
  audioStem,
  buildYtDlpArgs,
  bundledResource,
  COVER_NOTE_CONVERT_FAILED,
  COVER_NOTE_EMBEDDED,
  COVER_NOTE_EMBED_FAILED,
  COVER_NOTE_NONE,
  COVER_NOTE_SIDECAR,
  COVER_NOTE_WEBP_NEEDS_FFMPEG,
  findDownloadedThumbnail,
  findFfmpeg,
  findYtDlp,
  formatIngestStatus,
  mimeForCoverFile,
  planCoverAttach,
  relocateSidecar,
  survivingIngestPath,
  thumbnailCandidates,
} from "./ingest.ts"

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])

describe("findYtDlp", () => {
  test("uses MUSE_YT_DLP when the file exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-ytdlp-"))
    const binary = join(dir, "yt-dlp")
    writeFileSync(binary, "#!/bin/sh\n")
    chmodSync(binary, 0o755)
    expect(findYtDlp({ env: { MUSE_YT_DLP: binary }, which: () => null })).toBe(binary)
    rmSync(dir, { recursive: true, force: true })
  })

  test("uses bundled Resources/bin in a standalone tree", () => {
    const root = mkdtempSync(join(tmpdir(), "muse-app-"))
    const execPath = join(root, "Contents", "MacOS", "Muse")
    const bundled = bundledResource("bin", "yt-dlp", execPath)
    mkdirSync(dirname(bundled), { recursive: true })
    writeFileSync(bundled, "#!/bin/sh\n")
    chmodSync(bundled, 0o755)
    expect(
      findYtDlp({
        env: {},
        execPath,
        standalone: true,
        which: () => null,
      }),
    ).toBe(bundled)
    rmSync(root, { recursive: true, force: true })
  })

  test("returns null when missing", () => {
    expect(findYtDlp({ env: {}, standalone: false, which: () => null })).toBeNull()
  })
})

describe("findFfmpeg", () => {
  test("uses MUSE_FFMPEG when the file exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-ffmpeg-"))
    const binary = join(dir, "ffmpeg")
    writeFileSync(binary, "#!/bin/sh\n")
    chmodSync(binary, 0o755)
    expect(findFfmpeg({ env: { MUSE_FFMPEG: binary }, which: () => null })).toBe(binary)
    rmSync(dir, { recursive: true, force: true })
  })

  test("returns null when missing", () => {
    expect(findFfmpeg({ env: {}, standalone: false, which: () => null })).toBeNull()
  })
})

describe("buildYtDlpArgs", () => {
  test("always asks for a thumbnail and never embeds via yt-dlp postprocessors", () => {
    const args = buildYtDlpArgs({
      url: "https://soundcloud.com/dusk/night-bus",
      output: "/vault/inbox/%(title).200B.%(ext)s",
    })
    expect(args).toContain("--write-thumbnail")
    expect(args).toContain("--no-playlist")
    expect(args).toContain("https://soundcloud.com/dusk/night-bus")
    expect(args).not.toContain("--embed-thumbnail")
    expect(args).not.toContain("--convert-thumbnails")
    expect(args.indexOf("-o") + 1).toBe(args.indexOf("/vault/inbox/%(title).200B.%(ext)s"))
  })
})

describe("cover attach plan", () => {
  test("same-stem image candidates match Muse sidecar loading", () => {
    expect(thumbnailCandidates("/inbox/Night Bus.mp3")).toEqual([
      "/inbox/Night Bus.jpg",
      "/inbox/Night Bus.jpeg",
      "/inbox/Night Bus.png",
      "/inbox/Night Bus.webp",
    ])
    expect(mimeForCoverFile("/inbox/Night Bus.jpg")).toBe("image/jpeg")
    expect(mimeForCoverFile("/inbox/Night Bus.webp")).toBe("image/webp")
  })

  test("finds the thumbnail yt-dlp writes next to the audio file", () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-thumb-"))
    const audio = join(dir, "Night Bus.mp3")
    const thumb = join(dir, "Night Bus.jpg")
    writeFileSync(audio, "audio")
    writeFileSync(thumb, jpegBytes)
    expect(findDownloadedThumbnail(audio)).toBe(thumb)
    rmSync(dir, { recursive: true, force: true })
  })

  test("embeds JPEG/PNG, keeps WebP until ffmpeg can convert", () => {
    expect(planCoverAttach("/a.mp3", { thumbnail: null }).kind).toBe("none")
    expect(planCoverAttach("/a.mp3", { thumbnail: "/a.jpg" })).toEqual({
      kind: "embed",
      sidecar: "/a.jpg",
      mime: "image/jpeg",
      needsConvert: false,
      note: COVER_NOTE_EMBEDDED,
    })
    expect(planCoverAttach("/a.mp3", { thumbnail: "/a.webp", ffmpeg: null })).toEqual({
      kind: "sidecar-only",
      sidecar: "/a.webp",
      note: COVER_NOTE_WEBP_NEEDS_FFMPEG,
    })
    expect(planCoverAttach("/a.mp3", { thumbnail: "/a.webp", ffmpeg: "/usr/bin/ffmpeg" })).toEqual({
      kind: "embed",
      sidecar: "/a.webp",
      mime: "image/jpeg",
      needsConvert: true,
      note: COVER_NOTE_EMBEDDED,
    })
  })

  test("relocates a sidecar when identify renames the audio file", () => {
    const moved: string[][] = []
    const files = new Set(["/inbox/old.jpg"])
    const dest = relocateSidecar("/inbox/old.mp3", "/inbox/Artist - Title.mp3", {
      exists: (path) => files.has(path),
      rename: (from, to) => {
        moved.push([from, to])
        files.delete(from)
        files.add(to)
      },
    })
    expect(moved).toEqual([["/inbox/old.jpg", "/inbox/Artist - Title.jpg"]])
    expect(dest).toBe("/inbox/Artist - Title.jpg")
  })

  test("surviving path prefers the renamed identify result", () => {
    expect(survivingIngestPath({ path: "/b.wav" }, "/a.wav")).toBe("/b.wav")
    expect(survivingIngestPath({ keeper: "/keep.wav" }, "/a.wav")).toBe("/keep.wav")
    expect(survivingIngestPath({ kept: "/kept.wav" }, "/a.wav")).toBe("/kept.wav")
    expect(survivingIngestPath({}, "/a.wav")).toBe("/a.wav")
  })
})

describe("attachDownloadedCover", () => {
  test("embeds a JPEG sidecar through writeCover", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-attach-"))
    const audio = join(dir, "track.mp3")
    const thumb = `${audioStem(audio)}.jpg`
    writeFileSync(audio, "audio")
    writeFileSync(thumb, jpegBytes)
    const writes: { path: string; mime: string; bytes: Uint8Array }[] = []
    const result = await attachDownloadedCover(audio, {
      ffmpeg: null,
      writeCover: (path, mime, bytes) => {
        writes.push({ path, mime, bytes })
      },
    })
    expect(result).toEqual({ embedded: true, sidecar: thumb, note: COVER_NOTE_EMBEDDED })
    expect(writes).toHaveLength(1)
    expect(writes[0]?.mime).toBe("image/jpeg")
    expect(writes[0]?.path).toBe(audio)
    rmSync(dir, { recursive: true, force: true })
  })

  test("leaves WebP beside the file and explains when ffmpeg is missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-webp-"))
    const audio = join(dir, "track.mp3")
    const thumb = `${audioStem(audio)}.webp`
    writeFileSync(audio, "audio")
    writeFileSync(thumb, "RIFF")
    const result = await attachDownloadedCover(audio, { ffmpeg: null, writeCover: () => undefined })
    expect(result.embedded).toBe(false)
    expect(result.sidecar).toBe(thumb)
    expect(result.note).toBe(COVER_NOTE_WEBP_NEEDS_FFMPEG)
    rmSync(dir, { recursive: true, force: true })
  })

  test("converts WebP with ffmpeg then embeds JPEG", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-convert-"))
    const audio = join(dir, "track.mp3")
    const thumb = `${audioStem(audio)}.webp`
    writeFileSync(audio, "audio")
    writeFileSync(thumb, "RIFF")
    const writes: string[] = []
    const result = await attachDownloadedCover(audio, {
      ffmpeg: "/usr/bin/ffmpeg",
      convert: async (_ffmpeg, _input, output) => {
        writeFileSync(output, jpegBytes)
        return true
      },
      writeCover: (path) => {
        writes.push(path)
      },
    })
    expect(result.embedded).toBe(true)
    expect(result.note).toBe(COVER_NOTE_EMBEDDED)
    expect(result.sidecar?.endsWith(".jpg")).toBe(true)
    expect(writes).toEqual([audio])
    rmSync(dir, { recursive: true, force: true })
  })

  test("does not fail the download when convert or embed fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-fail-"))
    const audio = join(dir, "track.mp3")
    const webp = `${audioStem(audio)}.webp`
    writeFileSync(audio, "audio")
    writeFileSync(webp, "RIFF")
    const converted = await attachDownloadedCover(audio, {
      ffmpeg: "/usr/bin/ffmpeg",
      convert: async () => false,
    })
    expect(converted.embedded).toBe(false)
    expect(converted.note).toBe(COVER_NOTE_CONVERT_FAILED)

    const jpg = `${audioStem(audio)}.jpg`
    writeFileSync(jpg, jpegBytes)
    const failed = await attachDownloadedCover(audio, {
      ffmpeg: null,
      writeCover: () => {
        throw new Error("lofty")
      },
    })
    expect(failed.embedded).toBe(false)
    expect(failed.note).toBe(COVER_NOTE_EMBED_FAILED)
    rmSync(dir, { recursive: true, force: true })
  })

  test("says so when the source had no thumbnail", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-none-"))
    const audio = join(dir, "track.mp3")
    writeFileSync(audio, "audio")
    const result = await attachDownloadedCover(audio, { ffmpeg: null })
    expect(result).toEqual({ embedded: false, sidecar: null, note: COVER_NOTE_NONE })
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("formatIngestStatus", () => {
  test("surfaces the cover note on the status bar", () => {
    expect(formatIngestStatus({})).toBe("Downloaded")
    expect(formatIngestStatus({ coverNote: COVER_NOTE_EMBEDDED })).toBe(`Downloaded · ${COVER_NOTE_EMBEDDED}`)
    expect(formatIngestStatus({ coverNote: COVER_NOTE_WEBP_NEEDS_FFMPEG })).toBe(
      `Downloaded · ${COVER_NOTE_WEBP_NEEDS_FFMPEG}`,
    )
    expect(formatIngestStatus({ coverNote: COVER_NOTE_SIDECAR })).toBe(`Downloaded · ${COVER_NOTE_SIDECAR}`)
  })
})
