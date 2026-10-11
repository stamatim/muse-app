import { dirname, join, normalize, relative, resolve, sep } from "node:path"

import { DEFAULT_FILENAME_PATTERN, type AppSettings, type ResolvedSettings, type Room } from "./types.ts"

export const resolveSettings = (settings: AppSettings & { vaultPath: string }): ResolvedSettings => {
  const vaultPath = resolve(settings.vaultPath)
  const inboxPath = resolve(settings.inboxPath || join(vaultPath, "inbox"))
  const collectionPath = resolve(settings.collectionPath || join(vaultPath, "collection"))
  const coldStoragePath = resolve(settings.coldStoragePath || join(vaultPath, "cold storage"))
  const duplicatesPath = resolve(join(vaultPath, "duplicates"))
  const djLibraryPath = settings.djLibraryPath ? resolve(settings.djLibraryPath) : null
  const museDir = join(vaultPath, ".muse")
  return {
    vaultPath,
    inboxPath,
    collectionPath,
    coldStoragePath,
    duplicatesPath,
    djLibraryPath,
    filenamePattern: settings.filenamePattern?.trim() || DEFAULT_FILENAME_PATTERN,
    museDir,
    worksDir: join(museDir, "works"),
    schemaPath: join(museDir, "schema.yaml"),
    cachePath: join(museDir, "cache.sqlite"),
  }
}

export const isInside = (filePath: string, root: string): boolean => {
  const relativePath = relative(resolve(root), resolve(filePath))
  return relativePath === "" || (!relativePath.startsWith(`..${sep}`) && relativePath !== "..")
}

export const roomForPath = (settings: ResolvedSettings, filePath: string): Room | null => {
  const resolved = resolve(filePath)
  if (isInside(resolved, settings.inboxPath)) return "inbox"
  if (settings.djLibraryPath && isInside(resolved, settings.djLibraryPath)) return "dj"
  if (isInside(resolved, settings.coldStoragePath)) return "cold"
  if (isInside(resolved, settings.duplicatesPath)) return null
  if (isInside(resolved, settings.collectionPath)) return "collection"
  return null
}

export const destinationDirectory = (settings: ResolvedSettings, room: Room): string => {
  switch (room) {
    case "inbox":
      return settings.inboxPath
    case "collection":
      return settings.collectionPath
    case "cold":
      return settings.coldStoragePath
    case "dj":
      if (!settings.djLibraryPath) {
        throw new Error("DJ library path is not configured")
      }
      return settings.djLibraryPath
  }
}

export const parentDir = (filePath: string): string => dirname(normalize(filePath))
