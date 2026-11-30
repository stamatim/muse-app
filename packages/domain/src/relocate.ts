import { createHash } from "node:crypto"
import { constants, createReadStream } from "node:fs"
import { copyFile, link, mkdir, open, readdir, realpath, rename, rm, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"

export type RelocateIo = {
  mkdir(path: string): Promise<void>
  link(from: string, to: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  copyFile(from: string, to: string): Promise<void>
  /** Returns once the file's bytes are on the disk itself. */
  sync(path: string): Promise<void>
  exists(path: string): Promise<boolean>
  /** Whether two names are one directory entry, as `a.wav` and `A.wav` are on a Mac. */
  isSameEntry(a: string, b: string): Promise<boolean>
  rm(path: string): Promise<void>
}

const infoOf = (path: string) => stat(path).catch(() => null)

/** Looked up by folder: macOS gives two hard links to one file the same real path. */
const isSameEntry = async (a: string, b: string): Promise<boolean> => {
  const [left, right] = await Promise.all([a, b].map((path) => realpath(dirname(path)).catch(() => null)))
  if (left == null || left !== right) return false
  if (basename(a) === basename(b)) return true
  const names = await readdir(left)
  return !(names.includes(basename(a)) && names.includes(basename(b)))
}

export const syncFile = async (path: string): Promise<void> => {
  const file = await open(path, "r+")
  try {
    await file.sync()
  } finally {
    await file.close()
  }
}

const nodeIo: RelocateIo = {
  mkdir: (path) => mkdir(path, { recursive: true }).then(() => undefined),
  link,
  rename,
  copyFile: (from, to) => copyFile(from, to, constants.COPYFILE_EXCL),
  sync: syncFile,
  exists: async (path) => (await infoOf(path)) !== null,
  isSameEntry,
  rm: (path) => rm(path, { force: true }).then(() => undefined),
}

const codeOf = (error: unknown): string | undefined => (error as { code?: string } | null)?.code

/** Disks without hard links, such as exFAT. */
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EMLINK"])

const taken = (path: string) => new Error(`${basename(path)} already exists.`)

/**
 * Gives a file a new name on the same volume. A plain rename would silently replace whatever
 * is at the new name; a link fails instead, with no gap between looking and acting.
 */
const renameSafely = async (from: string, to: string, io: RelocateIo): Promise<void> => {
  try {
    await io.link(from, to)
  } catch (error) {
    const code = codeOf(error)
    if (code !== "EEXIST" && !NO_LINKS.has(code ?? "")) throw error
    if ((await io.exists(to)) && !(await io.isSameEntry(from, to))) throw taken(to)
    return io.rename(from, to)
  }
  await io.rm(from)
}

/**
 * Moves a file, including across volumes. Never replaces another file.
 * A crash leaves the bytes intact at the old path, the new path, or both.
 */
export const relocateFile = async (from: string, to: string, io: RelocateIo = nodeIo): Promise<void> => {
  if (from === to) return
  await io.mkdir(dirname(to))
  try {
    return await renameSafely(from, to, io)
  } catch (error) {
    if (codeOf(error) !== "EXDEV") throw error
  }

  const partial = `${to}.${process.pid}.${Date.now()}.muse-partial`
  try {
    await io.copyFile(from, partial)
    await io.sync(partial)
    await renameSafely(partial, to, io)
  } catch (error) {
    await io.rm(partial).catch(() => undefined)
    throw error
  }
  await io.rm(from)
}

const hashOf = async (path: string): Promise<string> => {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(path)) hash.update(chunk as Uint8Array)
  return hash.digest("hex")
}

/** Half-made copies from moving to `to` across volumes. */
const clearPartials = async (to: string): Promise<void> => {
  const dir = dirname(to)
  const prefix = `${basename(to)}.`
  for (const name of await readdir(dir).catch(() => [])) {
    if (!name.startsWith(prefix) || !/^\d+\.\d+\.muse-partial$/.test(name.slice(prefix.length))) continue
    await rm(join(dir, name), { force: true })
  }
}

/**
 * Cleans up after a move that may have been cut off. Returns whether the file is at `to`.
 * The only audio name it removes is one that has a second name for the very same file.
 */
export const finishMove = async (from: string, to: string): Promise<boolean> => {
  const [source, target] = await Promise.all([infoOf(from), infoOf(to)])
  if (!source && !target) return false
  await clearPartials(to)
  if (!target) return false
  if (!source) return true
  if (await isSameEntry(from, to)) return false
  if (source.ino !== 0 && source.ino === target.ino && source.dev === target.dev) {
    await rm(from)
    return true
  }
  // The copy arrived but the original is still here. It stays, as a duplicate.
  return source.size === target.size && (await hashOf(from)) === (await hashOf(to))
}
