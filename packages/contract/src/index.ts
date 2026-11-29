import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** Where a track came from. Each Source has an Inbox subfolder of the same name. */
export const SOURCES = ["Downtify", "Beatport", "WIP", "Other"] as const
export const Source = Schema.Literals(SOURCES)
export type Source = typeof Source.Type

export const VaultInfo = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
})
export type VaultInfo = typeof VaultInfo.Type

export const InboxTrack = Schema.Struct({
  /** Relative to the vault root, with `/` separators (ADR-0020). */
  path: Schema.String,
  fileName: Schema.String,
  source: Source,
  /** `reading` until the native module has decoded the file once. */
  state: Schema.Literals(["reading", "read", "unplayable"]),
  unplayableReason: Schema.NullOr(Schema.String),
  title: Schema.NullOr(Schema.String),
  artist: Schema.NullOr(Schema.String),
  format: Schema.String,
  durationSecs: Schema.NullOr(Schema.Number),
})
export type InboxTrack = typeof InboxTrack.Type

export const InboxState = Schema.Struct({
  /** Null until a vault is open. */
  vault: Schema.NullOr(VaultInfo),
  /** The vault from last time, when it could not be opened again. */
  unavailable: Schema.NullOr(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  tracks: Schema.Array(InboxTrack),
})
export type InboxState = typeof InboxState.Type

export class VaultUnavailable extends Schema.TaggedError<VaultUnavailable>()("VaultUnavailable", {
  path: Schema.String,
  reason: Schema.String,
}) {}

/** Everything the UI can ask of the domain. The only way the two talk (ADR-0017). */
export class MuseRpcs extends RpcGroup.make(
  /** Asks the shell for a folder. Null when the user cancels. */
  Rpc.make("ChooseVaultFolder", { success: Schema.NullOr(Schema.String) }),
  /** Opens a vault, creating any missing rooms, and remembers it for next time. */
  Rpc.make("OpenVault", {
    payload: { path: Schema.String },
    success: VaultInfo,
    error: VaultUnavailable,
  }),
  /** The Inbox now, then again after every change. */
  Rpc.make("WatchInbox", { success: InboxState, stream: true }),
) {}
