import { Effect, Stream } from "effect"
import { basename } from "node:path"
import { NotReady } from "@muse/contract"

import { isAudioFile } from "./audio.ts"
import { MuseFs } from "./fs.ts"
import { isIgnoredPath } from "./inbox-files.ts"
import { fromVaultPath, type Vault } from "./vault.ts"

/** Small enough that no one message over the channel is large. */
export const PREVIEW_CHUNK_BYTES = 1024 * 1024

/**
 * An audio file's bytes for the quick preview (#71), in pieces. Only a file in one of the rooms: the page can ask for
 * any path, and must never read `.muse/` or anything outside the vault.
 */
export const readAudio = (vault: Vault, path: string) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const fs = yield* MuseFs
      const refuse = new NotReady({ path, reason: "That file can’t be previewed." })
      const rooms = [vault.inbox, vault.library, vault.coldStorage].map((room) => basename(room))
      const [room, ...rest] = path.split("/")
      const isInRoom =
        rooms.includes(room ?? "") &&
        rest.length > 0 &&
        rest.every((part) => part !== "" && part !== "." && part !== "..") &&
        !isIgnoredPath(rest)
      if (!isInRoom || !isAudioFile(path)) return yield* refuse
      const file = fromVaultPath(vault, path)
      const info = yield* fs.stat(file).pipe(Effect.mapError(() => refuse))
      if (info.isDirectory) return yield* refuse
      const bytes = yield* fs.readBytes(file).pipe(Effect.mapError(() => refuse))
      const chunks = Array.from({ length: Math.ceil(bytes.length / PREVIEW_CHUNK_BYTES) }, (_, i) =>
        bytes.subarray(i * PREVIEW_CHUNK_BYTES, (i + 1) * PREVIEW_CHUNK_BYTES),
      )
      return Stream.fromIterable(chunks)
    }),
  )
