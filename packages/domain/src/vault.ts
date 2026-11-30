import { Effect } from "effect"
import { basename, join, relative, resolve, sep } from "node:path"
import { SOURCES, type VaultInfo, VaultUnavailable } from "@muse/contract"

import { MuseFs } from "./fs.ts"
import { resolveSettings } from "./rooms.ts"
import type { ResolvedSettings } from "./types.ts"

/** A v1 vault: rooms are folders under one root (ADR-0005). */
export type Vault = {
  readonly root: string
  readonly inbox: string
  readonly library: string
  readonly coldStorage: string
  readonly museDir: string
  readonly cachePath: string
  /** For the `.muse/works` helpers. */
  readonly settings: ResolvedSettings
}

export const vaultAt = (path: string): Vault => {
  const root = resolve(path)
  const settings = resolveSettings({
    vaultPath: root,
    inboxPath: join(root, "Inbox"),
    collectionPath: join(root, "Library"),
    coldStoragePath: join(root, "Cold storage"),
  })
  return {
    root,
    inbox: settings.inboxPath,
    library: settings.collectionPath,
    coldStorage: settings.coldStoragePath,
    museDir: settings.museDir,
    cachePath: settings.cachePath,
    settings,
  }
}

export const vaultInfo = (vault: Vault): VaultInfo => ({ path: vault.root, name: basename(vault.root) })

/** How a path is stored and shown: relative to the vault, `/` separated (ADR-0020). */
export const toVaultPath = (vault: Vault, path: string): string => relative(vault.root, path).split(sep).join("/")

export const fromVaultPath = (vault: Vault, path: string): string => join(vault.root, ...path.split("/"))

/** Error messages name whole paths, which mean nothing on another machine (ADR-0020). */
export const withoutRoot = (vault: Vault, text: string): string => text.replaceAll(vault.root + sep, "")

export const checkVault = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const refuse = (reason: string) => new VaultUnavailable({ path: vault.root, reason })
    const info = yield* fs.stat(vault.root).pipe(Effect.mapError(() => refuse("That folder is missing.")))
    if (!info.isDirectory) return yield* refuse("That is a file, not a folder.")
    // Only for the cache, which a reader builds too.
    yield* fs
      .mkdirp(vault.museDir)
      .pipe(Effect.mapError((error) => refuse(`Muse could not create .muse: ${withoutRoot(vault, error.cause)}`)))
  })

/** Creates the rooms that are missing. Never creates the vault folder itself: a missing one is an unplugged drive. */
export const prepareVault = (vault: Vault) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const refuse = (reason: string) => new VaultUnavailable({ path: vault.root, reason })
    yield* checkVault(vault)
    yield* Effect.forEach(
      [
        ...SOURCES.map((source) => join(vault.inbox, source)),
        vault.library,
        vault.coldStorage,
        vault.settings.worksDir,
      ],
      (dir) =>
        fs
          .mkdirp(dir)
          .pipe(Effect.mapError((error) => refuse(`Muse could not create ${toVaultPath(vault, dir)}: ${error.cause}`))),
      { discard: true },
    )
  })
