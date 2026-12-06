import { Effect } from "effect"
import { basename } from "node:path"

import { IdentityEngine } from "./identity.ts"
import { MuseFs } from "./fs.ts"
import { readSources } from "./muse-system.ts"
import type { CachedRead } from "./track-cache.ts"
import type { Tracks } from "./tracks.ts"
import type { Vault } from "./vault.ts"

/** Two encodes of one recording may differ by this much silence. */
const MAX_LENGTH_GAP = 2

/**
 * How good a format is. AIFF is the one lossless format whose tags rekordbox and CDJs all read.
 * An m4a may be ALAC, but is nearly always AAC.
 */
export const formatRank = (format: string): number => {
  if (format === "aiff") return 2
  return format === "wav" || format === "flac" ? 1 : 0
}

/** The best of a Work's Library files. There is one, unless files were added by hand. */
export const bestOf = (copies: readonly CachedRead[]): CachedRead | null =>
  [...copies].sort((a, b) => formatRank(b.format) - formatRank(a.format) || (a.path < b.path ? -1 : 1))[0] ?? null

/** Groups files into Works by what they sound like. */
export const openWorks = (vault: Vault, tracks: Tracks) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const engine = yield* IdentityEngine
    /** Fingerprints never change, so a pair only has to be compared once. */
    const compared = new Map<string, boolean>()

    const soundAlike = Effect.fnUntraced(function* (a: string, b: string) {
      const pair = a < b ? `${a} ${b}` : `${b} ${a}`
      const known = compared.get(pair)
      if (known !== undefined) return known
      const [left, right] = [yield* tracks.fingerprint(a), yield* tracks.fingerprint(b)]
      if (!left || !right) return false
      const same = yield* engine.sameRecording(left, right)
      compared.set(pair, same)
      return same
    })

    const isWip = Effect.fnUntraced(
      function* (read: CachedRead) {
        const folder = read.path.split("/").slice(0, 2).join("/").toLowerCase()
        if (folder === `${basename(vault.inbox)}/wip`.toLowerCase()) return true
        const sources = yield* readSources(vault.settings, read.identity).pipe(Effect.provideService(MuseFs, fs))
        return Object.values(sources).includes("WIP")
      },
      Effect.catch(() => Effect.succeed(true)),
    )

    /** A new mixdown of a WIP can be too close to the last one for a fingerprint, so there only equal samples count. */
    const isSameWork = Effect.fnUntraced(function* (a: CachedRead, b: CachedRead) {
      if (!a.playable || !b.playable) return false
      if (a.pcm !== "" && a.pcm === b.pcm) return true
      if (!a.identity || !b.identity) return false
      if (!(yield* soundAlike(a.identity, b.identity))) return false
      return !(yield* isWip(a)) && !(yield* isWip(b))
    })

    const among = (candidates: Iterable<CachedRead>) => {
      const byLength = new Map<number, CachedRead[]>()
      const slot = (secs: number) => Math.floor(secs / MAX_LENGTH_GAP)
      for (const read of candidates) {
        const key = slot(read.durationSecs)
        const there = byLength.get(key)
        if (there) there.push(read)
        else byLength.set(key, [read])
      }
      return (mine: CachedRead) => {
        const at = slot(mine.durationSecs)
        const near = [at - 1, at, at + 1]
          .flatMap((key) => byLength.get(key) ?? [])
          .filter(
            (other) => other.path !== mine.path && Math.abs(other.durationSecs - mine.durationSecs) <= MAX_LENGTH_GAP,
          )
        return Effect.filter(near, (other) => isSameWork(mine, other))
      }
    }

    const inRoom = (room: string) =>
      [...tracks.reads.values()].filter((read) => read.path.startsWith(`${basename(room)}/`))

    return {
      /** A lookup over the Library as it is now. */
      inLibrary: () => among(inRoom(vault.library)),
      inInbox: () => among(inRoom(vault.inbox)),
      /** Whether a file is a WIP: in the Inbox's WIP folder, or recorded as one. True when that can't be told. */
      isWip,
    }
  })

export type Works = Effect.Success<ReturnType<typeof openWorks>>
