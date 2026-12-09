import { Effect, FiberMap, Stream, SubscriptionRef } from "effect"
import { basename, posix, sep } from "node:path"
import { type InboxTrack, type SyncConflict, TAG_FIELDS } from "@muse/contract"

import { isAudioFile } from "./audio.ts"
import { MuseFs } from "./fs.ts"
import { conflictName, isConflictCopy } from "./inbox-files.ts"
import type { CachedRead } from "./track-cache.ts"
import { sameFile, type Tracks } from "./tracks.ts"
import { fromVaultPath, toVaultPath, type Vault } from "./vault.ts"

/** A Sync conflict card, and the reads of the two versions it was made from. */
export type Conflict = {
  readonly conflict: SyncConflict
  readonly copy: CachedRead
  readonly original: CachedRead
}

/** An Inbox track with its Sync conflict, which it waits on: nothing moves it until one version is kept. */
export const besideConflict = (track: InboxTrack, found: readonly SyncConflict[]): InboxTrack => {
  const conflict = found.find(({ original }) => original === track.path) ?? null
  return conflict ? { ...track, conflict, lane: track.lane && "attention" } : { ...track, conflict: null }
}

const stampOf = ({ size, mtimeMs }: CachedRead) => `${size}-${mtimeMs}`

/**
 * Finds Syncthing's conflict copies in the Inbox and the Library (#69). They are never arrivals, and never part of
 * the Library: only a card, beside the original. The Inbox's and Library's watchers pass on every path they ignore,
 * so this has no watcher of its own. Moves nothing, so a reader does it too.
 */
export const openConflicts = (vault: Vault, tracks: Tracks) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const work = yield* FiberMap.make<string>()
    /** Every conflict copy, by vault path, as last read. Not in `tracks`, which is only for real files of a room. */
    const copies = new Map<string, CachedRead>()
    const cards = yield* SubscriptionRef.make<ReadonlyMap<string, Conflict>>(new Map())

    const rooms = [vault.inbox, vault.library]

    const cardOf = (copy: CachedRead): Conflict | null => {
      const named = conflictName(basename(copy.path))
      if (!named) return null
      const path = posix.join(posix.dirname(copy.path), named.original)
      // Until the original has been read there is nothing to compare it with.
      const original = tracks.reads.get(path)
      if (!original) return null
      const differing = TAG_FIELDS.flatMap((field) => {
        const [mine, theirs] = [original.tags[field], copy.tags[field]]
        return mine === theirs ? [] : [{ field, original: mine, copy: theirs }]
      })
      const conflict: SyncConflict = {
        path: copy.path,
        original: path,
        device: named.device,
        savedAt: named.savedAt,
        isSameAudio: original.identity !== "" && original.identity === copy.identity,
        differing,
        revision: `${stampOf(original)}/${stampOf(copy)}`,
      }
      return { conflict, copy, original }
    }

    /** The page is sent everything after every change, so only real ones count. */
    const refresh = Effect.suspend(() => {
      const next = new Map<string, Conflict>()
      for (const copy of copies.values()) {
        const card = cardOf(copy)
        if (card) next.set(copy.path, card)
      }
      return Effect.flatMap(SubscriptionRef.get(cards), (now) =>
        Bun.deepEquals(now, next) ? Effect.void : SubscriptionRef.set(cards, next),
      )
    })

    const read = Effect.fnUntraced(function* (path: string, vaultPath: string) {
      const info = yield* tracks.settle(path)
      if (info) copies.set(vaultPath, yield* tracks.decode(path, info, "stored"))
      else copies.delete(vaultPath)
      yield* refresh
    })

    /** Looks at an ignored path of the Inbox or the Library, which may be a conflict copy. */
    const look = Effect.fnUntraced(function* (path: string) {
      const room = rooms.find((room) => path.startsWith(room + sep))
      if (!room) return
      const parts = path.slice(room.length + 1).split(sep)
      const name = parts.at(-1)!
      // Syncthing's temp files and Muse's own partial copies are hidden; so is anything in a hidden folder.
      if (parts.some((part) => part.startsWith(".")) || parts.slice(0, -1).some(isConflictCopy)) return
      if (!isConflictCopy(name) || !isAudioFile(name)) return
      const vaultPath = toVaultPath(vault, path)
      const info = yield* fs.stat(path).pipe(Effect.catch(() => Effect.succeed(null)))
      if (!info || info.isDirectory) {
        yield* FiberMap.remove(work, vaultPath)
        copies.delete(vaultPath)
        return yield* refresh
      }
      const known = copies.get(vaultPath)
      if (known && sameFile(info, known)) return yield* refresh
      yield* FiberMap.run(work, vaultPath, read(path, vaultPath))
    })

    // The originals come and go, and change, with everything else that is read.
    yield* SubscriptionRef.changes(tracks.version).pipe(
      Stream.runForEach(() => refresh),
      Effect.forkScoped,
    )

    return {
      look,
      /** Muse moved a file. A conflict copy it moved is known at once, without waiting for it to settle. */
      moved: Effect.fnUntraced(function* (from: string, read: CachedRead) {
        yield* FiberMap.remove(work, from)
        copies.delete(from)
        if (isConflictCopy(basename(read.path))) copies.set(read.path, read)
        yield* refresh
        yield* look(fromVaultPath(vault, read.path))
      }),
      /** The card for a conflict copy. */
      find: (path: string) => Effect.map(SubscriptionRef.get(cards), (now) => now.get(path) ?? null),
      /** Whether a file has a conflict copy beside it, on disk now, whether or not its card is shown yet. */
      isConflicted: Effect.fnUntraced(function* (path: string) {
        const names = yield* fs
          .readDir(posix.dirname(fromVaultPath(vault, path)))
          .pipe(Effect.catch(() => Effect.succeed<string[]>([])))
        const name = posix.basename(path)
        return names.some((other) => isAudioFile(other) && conflictName(other)?.original === name)
      }),
      changes: Stream.map(SubscriptionRef.changes(cards), (now): readonly SyncConflict[] =>
        [...now.values()].map(({ conflict }) => conflict).sort((a, b) => (a.path < b.path ? -1 : 1)),
      ),
    }
  })

export type Conflicts = Effect.Success<ReturnType<typeof openConflicts>>
