import { Effect, FiberMap, Schedule, Stream } from "effect"
import { basename, dirname, join, sep } from "node:path"

import { isAudioFile } from "./audio.ts"
import { MuseFs } from "./fs.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import { VaultWatcher } from "./ports.ts"
import { sameFile, type Tracks } from "./tracks.ts"
import { toVaultPath, type Vault } from "./vault.ts"

/**
 * Reads everything in the Library and Cold storage, in the background, and keeps up with changes
 * made outside Muse. Moves nothing, so a reader does it too.
 */
export const openStored = (
  vault: Vault,
  tracks: Tracks,
  /** Told of every path of the Library or Cold storage that is ignored, as a Sync conflict copy is one (#69). */
  ignored: (path: string) => Effect.Effect<void> = () => Effect.void,
) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const watcher = yield* VaultWatcher
    const work = yield* FiberMap.make<string>()
    /** By vault path, to the attempt that is reading it. */
    const waiting = new Map<string, symbol>()
    const listed = new Set<string>()

    const isUnder = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)

    /** Waits, like the Inbox does, for a file that is still being copied in. */
    const read = Effect.fnUntraced(function* (path: string) {
      const info = yield* tracks.settle(path)
      const known = tracks.reads.get(toVaultPath(vault, path))
      if (!info || (known && sameFile(info, known))) return
      yield* tracks.remember(yield* tracks.decode(path, info, "stored"))
    })

    const begin = Effect.fnUntraced(function* (path: string) {
      const vaultPath = toVaultPath(vault, path)
      const attempt = Symbol()
      waiting.set(vaultPath, attempt)
      yield* FiberMap.run(
        work,
        path,
        read(path).pipe(
          Effect.ensuring(
            Effect.suspend(() => {
              if (waiting.get(vaultPath) !== attempt) return Effect.void
              waiting.delete(vaultPath)
              return tracks.changed
            }),
          ),
        ),
      )
    })

    const forget = Effect.fnUntraced(function* (gone: (vaultPath: string) => boolean) {
      for (const path of [...waiting.keys()].filter(gone)) {
        waiting.delete(path)
        yield* FiberMap.remove(work, join(vault.root, path))
      }
      yield* tracks.forget([...tracks.reads.keys()].filter(gone))
    })

    /** `isSpelled` when the name comes from a folder listing. */
    const look: (path: string, isSpelled?: boolean) => Effect.Effect<void> = Effect.fnUntraced(function* (
      path: string,
      isSpelled = false,
    ) {
      const room = [vault.library, vault.coldStorage].find((room) => path === room || path.startsWith(room + sep))
      if (!room) return
      if (isIgnoredPath(path === room ? [] : path.slice(room.length + 1).split(sep))) return yield* ignored(path)
      const vaultPath = toVaultPath(vault, path)
      const info = yield* fs.stat(path).pipe(Effect.catch(() => Effect.succeed(null)))
      if (!info) return yield* forget((other) => isUnder(other, vaultPath))
      if (info.isDirectory) {
        const names = yield* fs.readDir(path).pipe(Effect.catch(() => Effect.succeed(null)))
        if (!names) return
        const there = new Set(names)
        yield* forget(
          (other) => other.startsWith(`${vaultPath}/`) && !there.has(other.slice(vaultPath.length + 1).split("/")[0]!),
        )
        return yield* Effect.forEach(names, (name) => look(join(path, name), true), { discard: true })
      }
      if (!isAudioFile(path)) return
      const known = tracks.reads.get(vaultPath)
      if (known && !isSpelled) {
        // On a case-insensitive disk the old path still resolves after `Track.wav` becomes `track.wav`.
        const names = yield* fs.readDir(dirname(path)).pipe(Effect.catch(() => Effect.succeed([basename(path)])))
        if (!names.includes(basename(path))) return yield* forget((other) => other === vaultPath)
      }
      if (!known || !sameFile(info, known)) yield* begin(path)
    })

    yield* Effect.forEach(
      [vault.library, vault.coldStorage],
      (room) =>
        Effect.gen(function* () {
          const changes = yield* watcher.watch(room)
          yield* look(room)
          listed.add(room)
          yield* tracks.changed
          yield* Stream.runForEach(changes, (path) => look(path))
        }).pipe(
          Effect.scoped,
          Effect.tapCause((cause) => Effect.logWarning(`${basename(room)} watcher`, cause)),
          Effect.retry(Schedule.spaced("5 seconds")),
          Effect.forkScoped,
        ),
      { discard: true },
    )

    /** Files that nothing at all is known about yet. */
    const unread = (room: string): readonly string[] =>
      [...waiting.keys()].filter((path) => path.startsWith(`${basename(room)}/`) && !tracks.reads.has(path))

    return {
      /** Null until the Library has been listed. */
      libraryLeft: () => (listed.has(vault.library) ? unread(vault.library).length : null),
      unreadInColdStorage: () => unread(vault.coldStorage),
    }
  })

export type Stored = Effect.Success<ReturnType<typeof openStored>>
