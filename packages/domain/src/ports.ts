/**
 * The edges of the domain: things outside the vault that the app supplies and tests replace.
 * The native module's port is `IdentityEngine`.
 */
import { Context, Data, type Effect, type Scope, type Stream } from "effect"

/** Native things only the desktop shell can do. */
export class Shell extends Context.Service<
  Shell,
  {
    /** Null when the user cancels. */
    readonly chooseFolder: Effect.Effect<string | null>
  }
>()("muse/Shell") {}

export class WatchFailed extends Data.TaggedError("WatchFailed")<{
  readonly root: string
  readonly cause: string
}> {}

/** Reports absolute paths under `root` that may have changed. Only a hint: the domain looks for itself. */
export class VaultWatcher extends Context.Service<
  VaultWatcher,
  {
    /** The outer effect returns once watching has begun, so a scan after it misses nothing. */
    watch(root: string): Effect.Effect<Stream.Stream<string, WatchFailed>, WatchFailed, Scope.Scope>
  }
>()("muse/VaultWatcher") {}

export type CatalogQuery = {
  readonly beatportId?: string
  readonly spotifyId?: string
  readonly isrc?: string
  readonly artist?: string
  readonly title?: string
  readonly durationSecs?: number
}

export type CatalogCandidate = {
  readonly catalog: "Beatport" | "Spotify"
  readonly id: string
  readonly match: "exact" | "fuzzy"
  readonly title: string
  readonly artist: string
  readonly durationSecs: number
}

export class CatalogUnreachable extends Data.TaggedError("CatalogUnreachable")<{ readonly catalog: string }> {}

/** Beatport and Spotify (#62 to #64). No live layer yet. */
export class Catalog extends Context.Service<
  Catalog,
  { lookup(query: CatalogQuery): Effect.Effect<readonly CatalogCandidate[], CatalogUnreachable> }
>()("muse/Catalog") {}

export class RekordboxUnreadable extends Data.TaggedError("RekordboxUnreadable")<{ readonly cause: string }> {}

/** This Mac's rekordbox database, read-only (#67). No live layer yet. */
export class RekordboxReader extends Context.Service<
  RekordboxReader,
  { readonly importedPaths: Effect.Effect<readonly string[], RekordboxUnreadable> }
>()("muse/RekordboxReader") {}

/** What this machine remembers outside any vault, because it holds absolute paths. */
export class MachineState extends Context.Service<
  MachineState,
  {
    readonly lastVault: Effect.Effect<string | null>
    rememberVault(path: string): Effect.Effect<void>
    /** This run of Muse, as the Writer lock names it. */
    readonly me: { readonly id: string; readonly name: string; readonly session: string }
    /** Whether a run on this machine is still going. */
    isRunning(session: string): boolean
  }
>()("muse/MachineState") {}
