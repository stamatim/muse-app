import { createHash } from "node:crypto"
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { Effect, Layer } from "effect"

import { formatFromPath } from "./audio.ts"
import { Downloader } from "./ingest.ts"
import { JobCancelled } from "./job-control.ts"
import { IdentityEngine } from "./identity.ts"
import { writeSineWav } from "./test-wav.ts"
import type { AudioTags, ProbeResult } from "./types.ts"

const tags = new Map<string, AudioTags>()
const covers = new Map<string, { mime: string; bytes: Uint8Array }>()
const similarities = new Map<string, number>()
let probeCalls = 0

const pairKey = (a: string, b: string): string => [a, b].sort().join("|")

export const setFakeSimilarity = (leftHash: string, rightHash: string, similarity: number): void => {
  similarities.set(pairKey(leftHash, rightHash), similarity)
}

export const probeCallCount = (): number => probeCalls

export const resetProbeCalls = (): void => {
  probeCalls = 0
}

const pcmHash = (path: string): string => {
  const buf = readFileSync(path)
  if (buf.length >= 44 && buf.subarray(0, 4).toString("ascii") === "RIFF") {
    return createHash("sha256").update(buf.subarray(44)).digest("hex")
  }
  return createHash("sha256").update(buf).digest("hex")
}

const fingerprintOf = (hash: string): number[] => {
  const numbers: number[] = []
  for (let i = 0; i < 8; i++) {
    numbers.push(Number.parseInt(hash.slice(i * 8, i * 8 + 8), 16) >>> 0)
  }
  return numbers
}

const probePath = (path: string): ProbeResult => {
  probeCalls += 1
  const buf = readFileSync(path)
  const unplayable = buf.toString("utf8").startsWith("not audio")
  const hash = unplayable ? "" : pcmHash(path)
  const stored = (hash && tags.get(hash)) || { hasCover: Boolean(hash && covers.has(hash)) }
  return {
    playable: !unplayable && buf.length > 16,
    unplayableReason: unplayable ? "test fixture" : null,
    pcmSha256: hash || null,
    fingerprint: hash ? fingerprintOf(hash) : [],
    identityHint: hash,
    format: formatFromPath(path),
    codec: formatFromPath(path),
    sampleRate: 44100,
    channels: 1,
    bitsPerSample: 16,
    durationSecs: 1,
    tags: { ...stored, hasCover: stored.hasCover || Boolean(hash && covers.has(hash)) },
  }
}

export const FakeIdentityLive = Layer.succeed(
  IdentityEngine,
  IdentityEngine.of({
    probe: (path) => Effect.sync(() => probePath(path)),
    sameWork: (a, b) =>
      Effect.sync(() => Boolean(a.playable && b.playable && a.pcmSha256 && a.pcmSha256 === b.pcmSha256)),
    compare: (a, b) =>
      Effect.sync(() => {
        if (!a.playable || !b.playable) return { same: false, similarity: 0 }
        if (a.pcmSha256 && a.pcmSha256 === b.pcmSha256) return { same: true, similarity: 1 }
        const injected =
          a.pcmSha256 && b.pcmSha256 ? similarities.get(pairKey(a.pcmSha256, b.pcmSha256)) : undefined
        const similarity = injected ?? 0
        return { same: similarity >= 0.85, similarity }
      }),
    readTags: (path) => Effect.sync(() => probePath(path).tags),
    writeTags: (path, next) =>
      Effect.sync(() => {
        tags.set(pcmHash(path), { ...next, hasCover: next.hasCover || covers.has(pcmHash(path)) })
      }),
    readCover: (path) => Effect.sync(() => covers.get(pcmHash(path)) ?? null),
    writeCover: (path, mime, bytes) =>
      Effect.sync(() => {
        const hash = pcmHash(path)
        covers.set(hash, { mime, bytes })
        const current = tags.get(hash) ?? { hasCover: true }
        tags.set(hash, { ...current, hasCover: true })
      }),
  }),
)

export const FakeDownloaderLive = Layer.succeed(
  Downloader,
  Downloader.of({
    downloadToInbox: (url, inboxPath, signal) => {
      if (signal?.aborted) return Effect.fail(new JobCancelled({ job: "Download" }))
      return Effect.sync(() => {
        const path = join(inboxPath, `${basename(url)}.wav`)
        writeSineWav(path, { freq: 330 })
        // Same-stem JPEG, as yt-dlp --write-thumbnail does for SoundCloud art.
        writeFileSync(`${path.slice(0, -4)}.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
        return { path, receipt: `test:${basename(url)}`, url }
      })
    },
  }),
)

export const copyAs = (from: string, to: string): void => {
  if (existsSync(from)) copyFileSync(from, to)
}

export const writeUnplayable = (path: string): void => {
  writeFileSync(path, "not audio")
}

export const resetFakeIdentity = (): void => {
  tags.clear()
  covers.clear()
  similarities.clear()
  probeCalls = 0
}
