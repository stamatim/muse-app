import { Context, Effect, Layer } from "effect"
import { randomUUID } from "node:crypto"
import {
  constants,
  copyFile,
  mkdir,
  open as openFile,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { dirname, join } from "node:path"

import { isAudioFile } from "./audio.ts"
import { FileIoFailed, FileMoveFailed, TrashFailed } from "./errors.ts"
import { finishMove, relocateFile, syncFile } from "./relocate.ts"
import { trashFile, type TrashChoice } from "./trash.ts"

const ioFail = (op: string, path: string, cause: unknown): FileIoFailed =>
  new FileIoFailed({
    op,
    path,
    cause: cause instanceof Error ? cause.message : String(cause),
  })

const moveFail = (from: string, to: string, cause: unknown): FileMoveFailed =>
  new FileMoveFailed({ from, to, cause: cause instanceof Error ? cause.message : String(cause) })

export type FileInfo = {
  mtimeMs: number
  size: number
  isDirectory: boolean
}

export class MuseFs extends Context.Service<
  MuseFs,
  {
    exists(path: string): Effect.Effect<boolean>
    mkdirp(path: string): Effect.Effect<void, FileIoFailed>
    readDir(path: string): Effect.Effect<string[], FileIoFailed>
    stat(path: string): Effect.Effect<FileInfo, FileIoFailed>
    /** With every symbolic link followed. */
    realPath(path: string): Effect.Effect<string, FileIoFailed>
    readText(path: string): Effect.Effect<string, FileIoFailed>
    writeText(path: string, text: string): Effect.Effect<void, FileIoFailed>
    /** Readers, Syncthing and a crash see the old contents or the new, never half of them. */
    writeAtomic(path: string, contents: string | Uint8Array): Effect.Effect<void, FileIoFailed>
    readBytes(path: string): Effect.Effect<Uint8Array, FileIoFailed>
    writeBytes(path: string, bytes: Uint8Array): Effect.Effect<void, FileIoFailed>
    /** Refuses to overwrite. Instant on APFS. */
    copyFile(from: string, to: string): Effect.Effect<void, FileIoFailed>
    /** Refuses to overwrite. */
    move(from: string, to: string): Effect.Effect<void, FileMoveFailed>
    /** Cleans up after a `move` that may have been cut off. Returns whether the file is at `to`. */
    finishMove(from: string, to: string): Effect.Effect<boolean, FileMoveFailed>
    /** Swaps a finished copy in over the original. A crash leaves one or the other, whole. */
    replace(copy: string, original: string): Effect.Effect<void, FileMoveFailed>
    remove(path: string): Effect.Effect<void, FileIoFailed>
    trash(path: string): Effect.Effect<string, TrashFailed>
    walkAudio(roots: readonly string[]): Effect.Effect<string[], FileIoFailed>
  }
>()("muse/MuseFs") {}

const exists = (path: string): Effect.Effect<boolean> =>
  Effect.tryPromise({
    try: async () => {
      try {
        await stat(path)
        return true
      } catch {
        return false
      }
    },
    catch: () => false,
  }).pipe(Effect.catch(() => Effect.succeed(false)))

export type NodeFsOptions = {
  /** Overrides where `trash` puts files, so tests never reach the real Trash. */
  trash?: Partial<TrashChoice>
}

export const makeNodeFs = (options: NodeFsOptions = {}): MuseFs["Service"] => ({
  exists,
  mkdirp: (path: string) =>
    Effect.tryPromise({
      try: () => mkdir(path, { recursive: true }).then(() => undefined),
      catch: (cause) => ioFail("mkdir", path, cause),
    }),
  readDir: (path: string) =>
    Effect.tryPromise({
      try: () => readdir(path),
      catch: (cause) => ioFail("readdir", path, cause),
    }),
  stat: (path: string) =>
    Effect.tryPromise({
      try: async () => {
        const info = await stat(path)
        return { mtimeMs: info.mtimeMs, size: info.size, isDirectory: info.isDirectory() }
      },
      catch: (cause) => ioFail("stat", path, cause),
    }),
  realPath: (path: string) =>
    Effect.tryPromise({
      try: () => realpath(path),
      catch: (cause) => ioFail("realpath", path, cause),
    }),
  readText: (path: string) =>
    Effect.tryPromise({
      try: () => readFile(path, "utf8"),
      catch: (cause) => ioFail("read", path, cause),
    }),
  writeText: (path: string, text: string) =>
    Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text, "utf8")
      },
      catch: (cause) => ioFail("write", path, cause),
    }),
  writeAtomic: (path: string, contents: string | Uint8Array) =>
    Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(path), { recursive: true })
        const partial = join(dirname(path), `.${randomUUID()}.muse-partial`)
        try {
          const file = await openFile(partial, "wx")
          try {
            await file.writeFile(contents)
            await file.sync()
          } finally {
            await file.close()
          }
          await rename(partial, path)
        } catch (cause) {
          await rm(partial, { force: true })
          throw cause
        }
      },
      catch: (cause) => ioFail("write", path, cause),
    }),
  readBytes: (path: string) =>
    Effect.tryPromise({
      try: () => readFile(path).then((buf) => new Uint8Array(buf)),
      catch: (cause) => ioFail("read", path, cause),
    }),
  writeBytes: (path: string, bytes: Uint8Array) =>
    Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bytes)
      },
      catch: (cause) => ioFail("write", path, cause),
    }),
  copyFile: (from: string, to: string) =>
    Effect.tryPromise({
      try: () => copyFile(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE),
      catch: (cause) => ioFail("copy", from, cause),
    }),
  move: (from: string, to: string) =>
    Effect.tryPromise({
      try: () => relocateFile(from, to),
      catch: (cause) => moveFail(from, to, cause),
    }),
  finishMove: (from: string, to: string) =>
    Effect.tryPromise({ try: () => finishMove(from, to), catch: (cause) => moveFail(from, to, cause) }),
  replace: (copy: string, original: string) =>
    Effect.tryPromise({
      try: async () => {
        await syncFile(copy)
        await rename(copy, original)
      },
      catch: (cause) => moveFail(copy, original, cause),
    }),
  remove: (path: string) =>
    Effect.tryPromise({
      try: () => rm(path, { force: true }),
      catch: (cause) => ioFail("remove", path, cause),
    }),
  trash: (path: string) =>
    Effect.tryPromise({
      try: () => trashFile(path, options.trash),
      catch: (cause) => new TrashFailed({ path, cause: cause instanceof Error ? cause.message : String(cause) }),
    }),
  walkAudio: (roots: readonly string[]) =>
    Effect.tryPromise({
      try: async () => {
        const out: string[] = []
        const seen = new Set<string>()
        const walk = async (dir: string) => {
          let entries: string[]
          try {
            entries = await readdir(dir)
          } catch {
            return
          }
          for (const name of entries) {
            if (name === ".muse" || name === "node_modules" || name === "duplicates") continue
            const full = join(dir, name)
            let info
            try {
              info = await stat(full)
            } catch {
              continue
            }
            if (info.isDirectory()) {
              await walk(full)
              continue
            }
            if (isAudioFile(full) && !seen.has(full)) {
              seen.add(full)
              out.push(full)
            }
          }
        }
        for (const root of roots) {
          await walk(root)
        }
        out.sort()
        return out
      },
      catch: (cause) => ioFail("walk", roots.join(","), cause),
    }),
})

export const MuseFsLive = Layer.succeed(MuseFs, makeNodeFs())
