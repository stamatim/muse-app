import { Effect, Layer } from "effect"

import { IdentityFailed } from "./errors.ts"
import { IdentityEngine } from "./identity.ts"
import type { AudioTags, ProbeResult } from "./types.ts"

const blank = (value: string | null | undefined): string | undefined => value ?? undefined

const toJsTags = (tags: AudioTags) => ({
  title: blank(tags.title),
  artist: blank(tags.artist),
  albumArtist: blank(tags.albumArtist),
  album: blank(tags.album),
  date: blank(tags.date),
  trackNumber: blank(tags.trackNumber),
  genres: blank(tags.genres),
  remixer: blank(tags.remixer),
  label: blank(tags.label),
  isrc: blank(tags.isrc),
  catalogNumber: blank(tags.catalogNumber),
  bpm: blank(tags.bpm),
  key: blank(tags.key),
  links: tags.links ? [...tags.links] : undefined,
  hasCover: tags.hasCover,
})

const toProbe = (result: ProbeResult): ProbeResult => ({
  ...result,
  unplayableReason: blank(result.unplayableReason),
  pcmSha256: blank(result.pcmSha256),
  tags: toJsTags(result.tags),
})

const toJsProbe = (result: ProbeResult) => ({
  playable: result.playable,
  unplayableReason: blank(result.unplayableReason),
  pcmSha256: blank(result.pcmSha256),
  fingerprint: result.fingerprint,
  identityHint: result.identityHint,
  format: result.format,
  codec: result.codec,
  sampleRate: result.sampleRate,
  channels: result.channels,
  bitsPerSample: result.bitsPerSample,
  durationSecs: result.durationSecs,
  tags: toJsTags(result.tags),
})

export const NativeIdentityLive = Layer.effect(
  IdentityEngine,
  Effect.tryPromise({
    try: async () => {
      const native = await import("@muse/identity")
      const wrap = <A>(path: string, run: () => A) =>
        Effect.try({
          try: run,
          catch: (cause) => new IdentityFailed({ path, cause: cause instanceof Error ? cause.message : String(cause) }),
        })
      return IdentityEngine.of({
        probe: (path) =>
          Effect.tryPromise({
            try: async () => toProbe(await native.probeAsync(path)),
            catch: (cause) =>
              new IdentityFailed({ path, cause: cause instanceof Error ? cause.message : String(cause) }),
          }),
        sameWork: (a, b) => Effect.sync(() => native.sameWork(toJsProbe(a), toJsProbe(b))),
        sameRecording: (a, b) => Effect.sync(() => native.sameRecording(a, b)),
        compare: (a, b) =>
          Effect.sync(() => {
            const left = toJsProbe(a)
            const right = toJsProbe(b)
            if (left.pcmSha256 && left.pcmSha256 === right.pcmSha256) {
              return { same: true, similarity: 1 }
            }
            const similarity = native.fingerprintSimilarity(left.fingerprint, right.fingerprint)
            return { same: native.sameWork(left, right), similarity }
          }),
        readTags: (path) => wrap(path, () => toJsTags(native.readTags(path))),
        writeTags: (path, tags) => wrap(path, () => native.writeTags(path, toJsTags(tags))),
        readCover: (path) =>
          wrap(path, () => {
            const cover = native.readCover(path)
            return cover ? { mime: cover.mime, bytes: new Uint8Array(cover.bytes) } : null
          }),
        writeCover: (path, mime, bytes) => wrap(path, () => native.writeCover(path, mime, Buffer.from(bytes))),
        removeCover: (path) => wrap(path, () => native.removeCover(path)),
        convertWavToAiff: (source, dest) => wrap(source, () => native.convertWavToAiff(source, dest)),
      })
    },
    catch: (cause) =>
      new IdentityFailed({
        path: "",
        cause: cause instanceof Error ? cause.message : String(cause),
      }),
  }),
)
