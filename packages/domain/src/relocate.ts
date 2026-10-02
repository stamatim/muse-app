import { copyFile, mkdir, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"

export type RelocateIo = {
  mkdir(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  copyFile(from: string, to: string): Promise<void>
  rm(path: string): Promise<void>
}

const nodeIo: RelocateIo = {
  mkdir: (path) => mkdir(path, { recursive: true }).then(() => undefined),
  rename,
  copyFile,
  rm: (path) => rm(path, { force: true }).then(() => undefined),
}

const isExdev = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: string }).code === "EXDEV"

/**
 * Move a file, including across volumes.
 * A crash leaves the bytes intact at the old path or at the final new path.
 * The source is removed only after the destination name exists.
 */
export const relocateFile = async (
  from: string,
  to: string,
  io: RelocateIo = nodeIo,
): Promise<void> => {
  if (from === to) return
  await io.mkdir(dirname(to))
  try {
    await io.rename(from, to)
    return
  } catch (error) {
    if (!isExdev(error)) throw error
  }

  const partial = `${to}.${process.pid}.${Date.now()}.muse-partial`
  try {
    await io.copyFile(from, partial)
    await io.rename(partial, to)
  } catch (error) {
    await io.rm(partial).catch(() => undefined)
    throw error
  }
  await io.rm(from)
}
