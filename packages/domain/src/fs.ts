import { Context, Effect, Layer } from "effect"
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { isAudioFile } from "./audio.ts"
import { FileMoveFailed, TrashFailed } from "./errors.ts"
import { relocateFile } from "./relocate.ts"
import { trashFile } from "./trash.ts"

export type FileInfo = {
  mtimeMs: number
  size: number
  isDirectory: boolean
}

export class MuseFs extends Context.Tag("MuseFs")<
  MuseFs,
  {
    exists(path: string): Effect.Effect<boolean>
    mkdirp(path: string): Effect.Effect<void>
    readDir(path: string): Effect.Effect<string[]>
    stat(path: string): Effect.Effect<FileInfo>
    readText(path: string): Effect.Effect<string>
    writeText(path: string, text: string): Effect.Effect<void>
    readBytes(path: string): Effect.Effect<Uint8Array>
    writeBytes(path: string, bytes: Uint8Array): Effect.Effect<void>
    move(from: string, to: string): Effect.Effect<void, FileMoveFailed>
    remove(path: string): Effect.Effect<void>
    trash(path: string): Effect.Effect<string, TrashFailed>
    walkAudio(roots: readonly string[]): Effect.Effect<string[]>
  }
>() {}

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
  }).pipe(Effect.catchAll(() => Effect.succeed(false)))

const nodeFs = {
  exists,
  mkdirp: (path: string) =>
    Effect.tryPromise({
      try: () => mkdir(path, { recursive: true }).then(() => undefined),
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  readDir: (path: string) =>
    Effect.tryPromise({
      try: () => readdir(path),
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  stat: (path: string) =>
    Effect.tryPromise({
      try: async () => {
        const info = await stat(path)
        return { mtimeMs: info.mtimeMs, size: info.size, isDirectory: info.isDirectory() }
      },
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  readText: (path: string) =>
    Effect.tryPromise({
      try: () => readFile(path, "utf8"),
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  writeText: (path: string, text: string) =>
    Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text, "utf8")
      },
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  readBytes: (path: string) =>
    Effect.tryPromise({
      try: () => readFile(path).then((buf) => new Uint8Array(buf)),
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  writeBytes: (path: string, bytes: Uint8Array) =>
    Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bytes)
      },
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  move: (from: string, to: string) =>
    Effect.tryPromise({
      try: () => relocateFile(from, to),
      catch: (cause) =>
        new FileMoveFailed({ from, to, cause: cause instanceof Error ? cause.message : String(cause) }),
    }),
  remove: (path: string) =>
    Effect.tryPromise({
      try: () => rm(path, { force: true }),
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
  trash: (path: string) =>
    Effect.tryPromise({
      try: () => trashFile(path),
      catch: (cause) =>
        new TrashFailed({ path, cause: cause instanceof Error ? cause.message : String(cause) }),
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
      catch: (cause) => new Error(String(cause)),
    }).pipe(Effect.orDie),
} satisfies Context.Tag.Service<typeof MuseFs>

export const MuseFsLive = Layer.succeed(MuseFs, nodeFs)
