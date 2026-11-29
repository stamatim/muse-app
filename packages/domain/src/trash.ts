import { existsSync, statSync } from "node:fs"
import { mkdir, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, extname, join, resolve } from "node:path"

import { relocateFile } from "./relocate.ts"

export type TrashKind = "freedesktop" | "macos"

export type TrashLocation = {
  filesDir: string
  infoDir: string | null
  kind: TrashKind
}

export type TrashChoice = {
  platform: NodeJS.Platform
  home: string
  xdgDataHome: string
  uid: number
  sameDevice: (left: string, right: string) => boolean
  mountPoint: (filePath: string) => string
}

const pad = (value: number): string => String(value).padStart(2, "0")

export const encodeTrashPath = (filePath: string): string =>
  filePath
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")

export const trashInfoBody = (originalPath: string, date = new Date()): string => {
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return `[Trash Info]\nPath=${encodeTrashPath(originalPath)}\nDeletionDate=${stamp}\n`
}

const freedesktop = (root: string): TrashLocation => ({
  filesDir: join(root, "files"),
  infoDir: join(root, "info"),
  kind: "freedesktop",
})

/** Walk up to a path that exists so device checks work before the trash dir is created. */
export const existingAnchor = (path: string): string => {
  let current = resolve(path)
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return current
}

export const devicesMatch = (left: string, right: string): boolean => {
  try {
    return statSync(existingAnchor(left)).dev === statSync(existingAnchor(right)).dev
  } catch {
    return false
  }
}

export const mountPointOf = (filePath: string): string => {
  let current = dirname(resolve(filePath))
  const dev = statSync(existingAnchor(current)).dev
  while (dirname(current) !== current) {
    const parent = dirname(current)
    try {
      if (statSync(parent).dev !== dev) return current
    } catch {
      return current
    }
    current = parent
  }
  return current
}

const stickyTrash = (top: string, uid: number): string | null => {
  const shared = join(top, ".Trash", String(uid))
  try {
    const info = statSync(shared)
    if (info.isDirectory() && (info.mode & 0o1000) !== 0) return shared
  } catch {
    return null
  }
  return null
}

export const chooseTrashLocation = (filePath: string, choice?: Partial<TrashChoice>): TrashLocation => {
  const platform = choice?.platform ?? process.platform
  const home = choice?.home ?? homedir()
  const uid = choice?.uid ?? process.getuid?.() ?? 0
  const sameDevice = choice?.sameDevice ?? devicesMatch
  const mountPoint = choice?.mountPoint ?? mountPointOf
  const fileDir = dirname(resolve(filePath))

  if (platform === "darwin") {
    if (sameDevice(fileDir, home)) {
      return { filesDir: join(home, ".Trash"), infoDir: null, kind: "macos" }
    }
    return {
      filesDir: join(mountPoint(filePath), ".Trashes", String(uid)),
      infoDir: null,
      kind: "macos",
    }
  }

  const xdg = choice?.xdgDataHome ?? process.env.XDG_DATA_HOME ?? join(home, ".local", "share")
  if (sameDevice(fileDir, xdg)) return freedesktop(join(xdg, "Trash"))

  const top = mountPoint(filePath)
  const shared = stickyTrash(top, uid)
  return freedesktop(shared ?? join(top, `.Trash-${uid}`))
}

const uniqueInDir = (directory: string, filename: string): string => {
  const first = join(directory, filename)
  if (!existsSync(first)) return first
  const ext = extname(filename)
  const stem = basename(filename, ext)
  for (let n = 2; n < 1000; n++) {
    const candidate = join(directory, `${stem} ${n}${ext}`)
    if (!existsSync(candidate)) return candidate
  }
  return join(directory, `${stem} ${Date.now()}${ext}`)
}

const trashWithFinder = async (filePath: string): Promise<void> => {
  const script = `tell application "Finder" to delete POSIX file ${JSON.stringify(filePath)}`
  const proc = Bun.spawn(["osascript", "-e", script], { stdout: "pipe", stderr: "pipe" })
  const code = await proc.exited
  if (code !== 0) {
    const err = (await new Response(proc.stderr).text()).trim()
    throw new Error(err || `osascript exited ${code}`)
  }
}

/** Move a file into the OS Trash. The bytes stay recoverable; this never unlinks the only copy. */
export const trashFile = async (filePath: string, choice?: Partial<TrashChoice>): Promise<string> => {
  const resolved = resolve(filePath)
  const platform = choice?.platform ?? process.platform
  if (platform === "win32") {
    throw new Error("Windows is not supported")
  }
  const info = await stat(resolved)
  if (!info.isFile()) {
    throw new Error("Only a file can be moved to the Trash")
  }

  if (platform === "darwin") {
    try {
      await trashWithFinder(resolved)
      if (!existsSync(resolved)) {
        return join(chooseTrashLocation(resolved, choice).filesDir, basename(resolved))
      }
    } catch {
      // Finder is unavailable (headless). Fall through to the Trash directory.
    }
  }

  const location = chooseTrashLocation(resolved, choice)
  await mkdir(location.filesDir, { recursive: true })
  if (location.infoDir) await mkdir(location.infoDir, { recursive: true })
  const dest = uniqueInDir(location.filesDir, basename(resolved))
  await relocateFile(resolved, dest)
  if (location.infoDir) {
    try {
      await writeFile(join(location.infoDir, `${basename(dest)}.trashinfo`), trashInfoBody(resolved), "utf8")
    } catch {
      // The file is already in the Trash. A missing info record still leaves it recoverable.
    }
  }
  return dest
}
