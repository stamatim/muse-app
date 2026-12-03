/**
 * The edges of the domain: things outside the vault that the app supplies and tests replace.
 * The native module's port is `IdentityEngine`.
 */
import {
  Context,
  Data,
  type Effect,
  type PubSub,
  type Redacted,
  type Scope,
  type Stream,
  type SubscriptionRef,
} from "effect"
import type { BeatportRequest, BeatportStatus, SignInFailed, SpotifyStatus, TagEdits } from "@muse/contract"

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

/** One of a catalog's tracks. */
export type CatalogTrack = {
  readonly id: string
  /** With the mix name. */
  readonly title: string
  readonly artists: readonly string[]
  readonly remixers: readonly string[]
  readonly durationSecs: number | null
  /** What the catalog has for each tag. */
  readonly tags: TagEdits
  readonly cover: string | null
}

export class CatalogUnreachable extends Data.TaggedError("CatalogUnreachable")<{ readonly cause: string }> {}

/** Nobody is signed in, or the sign-in that was kept has run out. */
export class CatalogSignedOut extends Data.TaggedError("CatalogSignedOut")<{}> {}

/** Beatport's catalog, through the user's own account. */
export class Beatport extends Context.Service<
  Beatport,
  {
    readonly status: SubscriptionRef.SubscriptionRef<BeatportStatus>
    /** Each request as it starts and as it ends. Only those listening when it is published hear it. */
    readonly requests: PubSub.PubSub<BeatportRequest>
    signIn(username: string, password: Redacted.Redacted): Effect.Effect<void, SignInFailed>
    readonly signOut: Effect.Effect<void, SignInFailed>
    track(id: string): Effect.Effect<CatalogTrack | null, CatalogUnreachable | CatalogSignedOut>
    byIsrc(isrc: string): Effect.Effect<readonly CatalogTrack[], CatalogUnreachable | CatalogSignedOut>
    /** Best first. May leave out some of what `track` has. */
    search(text: string): Effect.Effect<readonly CatalogTrack[], CatalogUnreachable | CatalogSignedOut>
    /** Null when there is no such picture. */
    cover(url: string): Effect.Effect<Uint8Array | null, CatalogUnreachable>
  }
>()("muse/Beatport") {}

/**
 * Spotify's catalog, through a Spotify app of the user's own (#64). `CatalogSignedOut` while no app is
 * connected, or after Spotify turned it down.
 */
export class Spotify extends Context.Service<
  Spotify,
  {
    readonly status: SubscriptionRef.SubscriptionRef<SpotifyStatus>
    connect(clientId: string, secret: Redacted.Redacted): Effect.Effect<void, SignInFailed>
    readonly disconnect: Effect.Effect<void, SignInFailed>
    track(id: string): Effect.Effect<CatalogTrack | null, CatalogUnreachable | CatalogSignedOut>
    byIsrc(isrc: string): Effect.Effect<readonly CatalogTrack[], CatalogUnreachable | CatalogSignedOut>
  }
>()("muse/Spotify") {}

export class SecretsFailed extends Data.TaggedError("SecretsFailed")<{ readonly cause: string }> {}

/** Where this machine keeps what nobody else may read: the Keychain. */
export class Secrets extends Context.Service<
  Secrets,
  {
    get(name: string): Effect.Effect<string | null, SecretsFailed>
    /** Null forgets it. */
    set(name: string, value: string | null): Effect.Effect<void, SecretsFailed>
  }
>()("muse/Secrets") {}

export class RekordboxUnreadable extends Data.TaggedError("RekordboxUnreadable")<{ readonly cause: string }> {}

export type RekordboxReading =
  /** rekordbox was never set up on this machine. */
  | { readonly state: "absent" }
  | { readonly state: "unchanged" }
  /** Absolute paths, as rekordbox spells them. */
  | { readonly state: "read"; readonly stamp: string; readonly paths: readonly string[] }

/** This Mac's rekordbox database, read-only. */
export class RekordboxReader extends Context.Service<
  RekordboxReader,
  {
    /** `unchanged` when nothing has changed since the reading with that stamp. */
    read(since: string | null): Effect.Effect<RekordboxReading, RekordboxUnreadable>
  }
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
