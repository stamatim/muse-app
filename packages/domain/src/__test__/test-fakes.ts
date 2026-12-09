import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Layer } from "effect"

import { formatFromPath } from "../audio.ts"
import { makeNodeFs, MuseFs } from "../fs.ts"
import { IdentityFailed } from "../errors.ts"
import { IdentityEngine } from "../identity.ts"
import type { AudioTags, ProbeResult } from "../types.ts"

const pairKey = (a: string, b: string): string => [a, b].sort().join("|")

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

const fileHash = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex")

const makeFakeIdentity = () => {
  const tags = new Map<string, AudioTags>()
  /** By the whole file's hash: tags of one file only, as a Sync conflict copy has. */
  const ownTags = new Map<string, AudioTags>()
  const covers = new Map<string, { mime: string; bytes: Uint8Array }>()
  const similarities = new Map<string, number>()
  const alike = new Set<string>()
  let probeCalls = 0

  const probePath = (path: string): ProbeResult => {
    probeCalls += 1
    const buf = readFileSync(path)
    const unplayable = buf.toString("utf8").startsWith("not audio")
    const hash = unplayable ? "" : pcmHash(path)
    const stored = (hash && (ownTags.get(fileHash(path)) ?? tags.get(hash))) || {
      hasCover: Boolean(hash && covers.has(hash)),
    }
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

  /** Files the fake refuses to convert, as the native module does a float WAV. */
  const unconvertible = new Set<string>()
  let conversions = 0

  const engine = IdentityEngine.of({
    probe: (path) => Effect.sync(() => probePath(path)),
    sameWork: (a, b) =>
      Effect.sync(() => Boolean(a.playable && b.playable && a.pcmSha256 && a.pcmSha256 === b.pcmSha256)),
    sameRecording: (a, b) => Effect.sync(() => a.join() === b.join() || alike.has(pairKey(a.join(), b.join()))),
    compare: (a, b) =>
      Effect.sync(() => {
        if (!a.playable || !b.playable) return { same: false, similarity: 0 }
        if (a.pcmSha256 && a.pcmSha256 === b.pcmSha256) return { same: true, similarity: 1 }
        const injected = a.pcmSha256 && b.pcmSha256 ? similarities.get(pairKey(a.pcmSha256, b.pcmSha256)) : undefined
        const similarity = injected ?? 0
        return { same: similarity >= 0.85, similarity }
      }),
    readTags: (path) => Effect.sync(() => probePath(path).tags),
    writeTags: (path, next) =>
      Effect.sync(() => {
        const written = { ...next, hasCover: next.hasCover || covers.has(pcmHash(path)) }
        const file = fileHash(path)
        if (ownTags.has(file)) ownTags.set(file, written)
        else tags.set(pcmHash(path), written)
      }),
    readCover: (path) => Effect.sync(() => covers.get(pcmHash(path)) ?? null),
    writeCover: (path, mime, bytes) =>
      Effect.sync(() => {
        const hash = pcmHash(path)
        covers.set(hash, { mime, bytes })
        const current = tags.get(hash) ?? { hasCover: true }
        tags.set(hash, { ...current, hasCover: true })
      }),
    removeCover: (path) =>
      Effect.sync(() => {
        const hash = pcmHash(path)
        covers.delete(hash)
        tags.set(hash, { ...tags.get(hash), hasCover: false })
      }),
    // The samples alone, so the AIFF is the same audio. Tags are keyed by audio here, so it has the WAV's at once.
    convertWavToAiff: (source, dest) =>
      Effect.suspend(() => {
        if (existsSync(dest))
          return Effect.fail(new IdentityFailed({ path: source, cause: "destination already exists" }))
        const buf = readFileSync(source)
        if (unconvertible.has(pcmHash(source)) || buf.subarray(0, 4).toString("ascii") !== "RIFF") {
          return Effect.fail(new IdentityFailed({ path: source, cause: "convert: unsupported WAV" }))
        }
        conversions += 1
        writeFileSync(dest, buf.subarray(44))
        return Effect.void
      }),
  })

  return {
    engine,
    probeCalls: () => probeCalls,
    conversions: () => conversions,
    /** Makes converting this file fail, as a float WAV would. */
    refuseToConvert: (path: string): void => void unconvertible.add(pcmHash(path)),
    /** Makes two files sound like one recording although their samples differ. */
    makeAlike: (left: string, right: string): void => {
      alike.add(pairKey(probePath(left).fingerprint.join(), probePath(right).fingerprint.join()))
    },
    /**
     * Gives one file tags of its own, which other files of the same audio don't share, as when the same file was
     * tagged differently on two machines. Its copies have them too.
     */
    tagFile: (path: string, next: AudioTags): void => {
      ownTags.set(fileHash(path), next)
    },
    setSimilarity: (leftHash: string, rightHash: string, similarity: number): void => {
      similarities.set(pairKey(leftHash, rightHash), similarity)
    },
    reset: (): void => {
      tags.clear()
      ownTags.clear()
      covers.clear()
      similarities.clear()
      probeCalls = 0
    },
  }
}

/** Test handle on the fake engine. Each layer build gets its own state. */
export class FakeIdentity extends Context.Service<FakeIdentity, ReturnType<typeof makeFakeIdentity>>()(
  "muse/test/FakeIdentity",
) {}

/** Where the test layer's Trash lives. Always a temp directory, never the real Trash. */
export class TestTrash extends Context.Service<TestTrash, { readonly dataHome: string }>()("muse/test/TestTrash") {}

const IdentityLayer = Layer.effect(
  IdentityEngine,
  Effect.map(FakeIdentity, (fake) => fake.engine),
).pipe(Layer.provideMerge(Layer.effect(FakeIdentity, Effect.sync(makeFakeIdentity))))

const FsLayer = Layer.effect(
  MuseFs,
  Effect.map(TestTrash, ({ dataHome }) => makeNodeFs({ trash: { platform: "linux", xdgDataHome: dataHome } })),
).pipe(
  Layer.provideMerge(
    Layer.effect(
      TestTrash,
      Effect.sync(() => ({ dataHome: mkdtempSync(join(tmpdir(), "muse-xdg-")) })),
    ),
  ),
)

export const TestLayer = Layer.mergeAll(IdentityLayer, FsLayer)

export const writeUnplayable = (path: string): void => {
  writeFileSync(path, "not audio")
}
