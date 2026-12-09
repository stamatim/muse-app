import { Schema, Struct } from "effect"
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

const Text = Schema.NullOr(Schema.String)

/** ADR-0008's embedded tags, without the cover. */
export const TrackTags = Schema.Struct({
  title: Text,
  artist: Text,
  albumArtist: Text,
  album: Text,
  date: Text,
  genres: Text,
  remixer: Text,
  label: Text,
  isrc: Text,
  catalogNumber: Text,
})
export type TrackTags = typeof TrackTags.Type

export const TAG_FIELDS = Struct.keys(TrackTags.fields)
export const TagField = Schema.Literals(TAG_FIELDS)
export type TagField = typeof TagField.Type

/** Longer than any real tag. */
export const MAX_TAG_LENGTH = 500

/** Where a tag's current value came from. The first of these that has one wins. */
export const ORIGINS = ["You", "Beatport", "Spotify", "File"] as const
export const Origin = Schema.Literals(ORIGINS)
export type Origin = typeof Origin.Type

/** Changed tags only. Null clears one. */
export const TagEdits = TrackTags.mapFields(Struct.map(Schema.optionalKey))
export type TagEdits = typeof TagEdits.Type

/** A value a tag could have, and who says so. */
export const TagValue = Schema.Struct({ origin: Origin, value: Schema.String })
export type TagValue = typeof TagValue.Type

/** A catalog's track, as a card shows it. */
export const MatchCandidate = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  artist: Schema.String,
  label: Text,
  date: Text,
  durationSecs: Schema.NullOr(Schema.Number),
})
export type MatchCandidate = typeof MatchCandidate.Type

/** How many candidates a Pick a match card offers. */
export const MAX_CANDIDATES = 3

/** What Beatport has for a track. */
export const Match = Schema.Struct({
  /**
   * `waiting` until it has been looked up, `pick` is the Pick a match card and `none` the No match
   * card. `declined` is the user saying that nothing there is this track.
   */
  state: Schema.Literals(["waiting", "matched", "pick", "none", "declined"]),
  track: Schema.NullOr(MatchCandidate),
  /** What made it this one. */
  by: Schema.NullOr(Schema.Literals(["track ID", "ISRC", "search", "you"])),
  candidates: Schema.Array(MatchCandidate),
})
export type Match = typeof Match.Type

/** What Spotify has for a Downtify track. Only a track ID or an ISRC makes a match, so there is nothing to pick. */
export const SpotifyMatch = Schema.Struct({
  /** `waiting` until Spotify has been asked. */
  state: Schema.Literals(["waiting", "matched", "none"]),
  track: Schema.NullOr(MatchCandidate),
  by: Schema.NullOr(Schema.Literals(["track ID", "ISRC"])),
})
export type SpotifyMatch = typeof SpotifyMatch.Type

export const MissingField = Schema.Struct({
  field: Schema.Literals(["Title", "Artist", "Cover", "ISRC", "Label"]),
  reason: Schema.Literals(["missing", "too small", "unreadable"]),
})
export type MissingField = typeof MissingField.Type

/** The file Muse keeps in the Library for a Work. */
export const Keeper = Schema.Struct({ path: Schema.String, format: Schema.String })
export type Keeper = typeof Keeper.Type

/** Whether rekordbox has a file, on any Mac. */
export const RekordboxUse = Schema.Struct({
  /** `unknown` when no Mac is known to have it, but one is in `unreadable` or `behind`. */
  state: Schema.Literals(["checking", "clear", "imported", "unknown"]),
  /** The Macs that have it. */
  machines: Schema.Array(Schema.String),
  /** The Macs that couldn't read their database. They may be in `machines` too, from before. */
  unreadable: Schema.Array(Schema.String),
  /** The Macs that haven't checked in since a file came to the Library. */
  behind: Schema.Array(Schema.String),
  /** The files they have, when there are several of the Work. */
  paths: Schema.Array(Schema.String),
})
export type RekordboxUse = typeof RekordboxUse.Type

/** A Keeper, with every Library file of its Work and whether rekordbox has any of them. */
export const InboxKeeper = Schema.Struct({
  ...Keeper.fields,
  files: Schema.Array(Schema.String),
  rekordbox: RekordboxUse,
})
export type InboxKeeper = typeof InboxKeeper.Type

/**
 * A WIP in the Library that an Inbox WIP may be a newer Version of, judged by artist and title (#70). The user says
 * whether it is: linked, the new one becomes the Keeper and the old one goes to Cold storage.
 */
export const VersionCandidate = Schema.Struct({
  path: Schema.String,
  format: Schema.String,
  title: Text,
  artist: Text,
})
export type VersionCandidate = typeof VersionCandidate.Type

export const VersionChoice = Schema.Literals(["link", "separate"])
export type VersionChoice = typeof VersionChoice.Type

/** A tag the two versions of a Sync conflict disagree on. */
export const TagDifference = Schema.Struct({ field: TagField, original: Text, copy: Text })
export type TagDifference = typeof TagDifference.Type

/**
 * A Syncthing conflict copy of an Inbox or Library file (#69): the version another machine saved, beside the original
 * in the same folder. It is never an arrival. The user keeps one; the other goes to Cold storage.
 */
export const SyncConflict = Schema.Struct({
  /** The conflict copy. */
  path: Schema.String,
  /** The file it is a copy of. */
  original: Schema.String,
  /** The short ID of the Syncthing device whose version lost, when the name says. */
  device: Schema.NullOr(Schema.String),
  /** When Syncthing made the copy, as its name says: `YYYY-MM-DD HH:MM:SS`, in that machine's time. */
  savedAt: Schema.String,
  isSameAudio: Schema.Boolean,
  /** The tags that differ, in the order of `TAG_FIELDS`. */
  differing: Schema.Array(TagDifference),
  /** Changes whenever either file does. */
  revision: Schema.String,
})
export type SyncConflict = typeof SyncConflict.Type

/** One Mac that shares what its rekordbox has. */
export const RekordboxMac = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  thisMac: Schema.Boolean,
  isReadable: Schema.Boolean,
  /** ISO 8601, UTC. Null for this Mac, and for one that never read its database. */
  lastCheckIn: Schema.NullOr(Schema.String),
})
export type RekordboxMac = typeof RekordboxMac.Type

export const InboxTrack = Schema.Struct({
  /** Relative to the vault root, with `/` separators (ADR-0020). */
  path: Schema.String,
  fileName: Schema.String,
  source: Source,
  /** `reading` until the native module has decoded the file once. */
  state: Schema.Literals(["reading", "read", "unplayable"]),
  unplayableReason: Schema.NullOr(Schema.String),
  /** What the user, Beatport, Spotify and the file say, in that order. Approving writes it into the file. */
  tags: TrackTags,
  /** `You` for a field the user cleared, too. Otherwise null for a field with no value. */
  origins: Schema.Record(TagField, Schema.NullOr(Origin)),
  /** What the other Origins say, where that is something else. */
  others: Schema.Record(TagField, Schema.Array(TagValue)),
  /** Shortest side of the cover in pixels. */
  coverSide: Schema.NullOr(Schema.Number),
  /** Null without a cover. Approving embeds one from Beatport. */
  coverOrigin: Schema.NullOr(Origin),
  /** Null for a track that isn't enriched: a WIP, or any while nobody is signed in to Beatport. */
  match: Schema.NullOr(Match),
  /**
   * Null for a track that isn't enriched from Spotify: any but a Downtify one, or one Spotify hasn't been asked
   * about and won't be while it isn't connected. What it said before stays after it is disconnected.
   */
  spotify: Schema.NullOr(SpotifyMatch),
  /** Changes whenever the file does, so a cover is only fetched again when it might differ. */
  revision: Schema.String,
  /** Null while the file is being read or enriched. */
  lane: Schema.NullOr(Schema.Literals(["ready", "attention"])),
  /** The Required fields still missing. Never empty on a Missing field card, which no other card is. */
  missing: Schema.Array(MissingField),
  /** The filename the track would get in the Library. */
  targetName: Schema.NullOr(Schema.String),
  format: Schema.String,
  durationSecs: Schema.NullOr(Schema.Number),
  /** The Library's file of this Work. Approving moves it to Cold storage. */
  keeper: Schema.NullOr(InboxKeeper),
  /**
   * Set when the Keeper may be in rekordbox, so only `ResolveCard` may swap it. `upgrade` is the
   * Upgrade available card; `replace` is the same question about a file that is no better.
   */
  swap: Schema.NullOr(Schema.Literals(["upgrade", "replace"])),
  /** Set on the Version link card: a WIP in the Library this one may be a newer Version of. Only ever for a WIP. */
  version: Schema.NullOr(VersionCandidate),
  /**
   * Beatport's genre for this track, when it isn't mapped to one of the user's genres yet (#65). Until it is, the
   * track has no genre from Beatport.
   */
  unmappedGenre: Schema.NullOr(Schema.String),
  /** The Sync conflict card, when another machine saved a version of this file too. It waits until one is kept. */
  conflict: Schema.NullOr(SyncConflict),
})
export type InboxTrack = typeof InboxTrack.Type

export const InboxState = Schema.Struct({
  /** Null until a vault is open. */
  vault: Schema.NullOr(VaultInfo),
  /** The vault from last time, when it could not be opened again. */
  unavailable: Schema.NullOr(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  tracks: Schema.Array(InboxTrack),
  /** Every Sync conflict in the Inbox and the Library. One in the Inbox is on its original's track too. */
  conflicts: Schema.Array(SyncConflict),
  /** Library files not read yet. Nothing can be approved until it is 0. Null before Muse has counted them. */
  libraryLeft: Schema.NullOr(Schema.Number),
})
export type InboxState = typeof InboxState.Type

/** `version` is an old Version of a WIP, replaced by a newer one the user linked to it. `conflict` is the version of a Sync conflict that wasn't kept. */
export const ColdReason = Schema.Literals(["duplicate", "replaced", "version", "conflict"])
export type ColdReason = typeof ColdReason.Type

export const ColdTrack = Schema.Struct({
  path: Schema.String,
  fileName: Schema.String,
  /** Null for a file Muse didn't put there. */
  reason: Schema.NullOr(ColdReason),
  /** False until the native module has decoded the file once. */
  read: Schema.Boolean,
  title: Text,
  artist: Text,
  format: Schema.String,
  durationSecs: Schema.NullOr(Schema.Number),
  keeper: Schema.NullOr(Keeper),
})
export type ColdTrack = typeof ColdTrack.Type

/** A row of the Library table. Its tags are what the file says. */
export const LibraryTrack = Schema.Struct({
  path: Schema.String,
  fileName: Schema.String,
  title: Text,
  artist: Text,
  label: Text,
  catalogNumber: Text,
  format: Schema.String,
  durationSecs: Schema.NullOr(Schema.Number),
  rekordbox: RekordboxUse,
})
export type LibraryTrack = typeof LibraryTrack.Type

export class VaultUnavailable extends Schema.TaggedError<VaultUnavailable>()("VaultUnavailable", {
  path: Schema.String,
  reason: Schema.String,
}) {}

/** The track isn't where the UI thought, or isn't ready. Nothing was changed. */
export class NotReady extends Schema.TaggedError<NotReady>()("NotReady", {
  path: Schema.String,
  reason: Schema.String,
}) {}

/** A different file already has that name. Nothing was changed. */
export class NameTaken extends Schema.TaggedError<NameTaken>()("NameTaken", {
  path: Schema.String,
  taken: Schema.String,
}) {}

/** The disk refused. The file is where it was. */
export class ChangeFailed extends Schema.TaggedError<ChangeFailed>()("ChangeFailed", {
  path: Schema.String,
  reason: Schema.String,
}) {}

/** Another machine is the Writer. Nothing was changed. */
export class NotWriter extends Schema.TaggedError<NotWriter>()("NotWriter", {}) {}

/** The Writer has checked in too recently to be taken over from. */
export class WriterBusy extends Schema.TaggedError<WriterBusy>()("WriterBusy", {
  holder: Schema.NullOr(Schema.String),
}) {}

export class CoverRejected extends Schema.TaggedError<CoverRejected>()("CoverRejected", {
  path: Schema.String,
  reason: Schema.Literals(["too small", "unreadable", "too large"]),
}) {}

/** That value can't be kept. Nothing was changed. */
export class EditRejected extends Schema.TaggedError<EditRejected>()("EditRejected", {
  path: Schema.String,
  field: TagField,
  reason: Schema.Literals(["not a date", "too long", "not a genre of yours"]),
}) {}

/** That genre can't be kept or mapped to. Nothing was changed. */
export class GenreRejected extends Schema.TaggedError<GenreRejected>()("GenreRejected", {
  genre: Schema.String,
  reason: Schema.Literals(["too long", "not a genre of yours"]),
}) {}

/**
 * The user's own genres, the only ones a Genre tag is ever written with, and what each Beatport genre is mapped to
 * (#65). A Beatport genre with a sub-genre is `Genre › Sub-genre`.
 */
export const Genres = Schema.Struct({
  genres: Schema.Array(Schema.String),
  beatport: Schema.Record(Schema.String, Schema.String),
})
export type Genres = typeof Genres.Type

/** Between a Beatport genre and its sub-genre. */
export const SUB_GENRE = " › "

export class SignInFailed extends Schema.TaggedError<SignInFailed>()("SignInFailed", {
  reason: Schema.Literals(["wrong login", "unreachable", "not understood", "not kept"]),
}) {}

/** Beatport couldn't be asked. Nothing was changed. */
export class CatalogFailed extends Schema.TaggedError<CatalogFailed>()("CatalogFailed", {
  reason: Schema.Literals(["unreachable", "signed out"]),
}) {}

/** This machine's Beatport account. */
export const BeatportStatus = Schema.Struct({
  /** `expired` when Beatport no longer takes the sign-in that was kept. */
  state: Schema.Literals(["signed out", "signed in", "expired"]),
  username: Text,
  /** Neither its API nor its public pages answered the last time Muse asked. */
  unreachable: Schema.Boolean,
  /** Its API didn't answer the last time Muse asked, but its public pages did. */
  fallback: Schema.Boolean,
})
export type BeatportStatus = typeof BeatportStatus.Type

/**
 * This machine's connection to Spotify, through a Spotify app of the user's own (#64). Only Downtify
 * tracks are enriched from it.
 */
export const SpotifyStatus = Schema.Struct({
  /** `refused` when Spotify no longer takes the app that was kept. */
  state: Schema.Literals(["not connected", "connected", "refused"]),
  /** The app's client ID. Its secret is never sent. */
  clientId: Text,
  /** Spotify didn't answer the last time Muse asked. */
  unreachable: Schema.Boolean,
})
export type SpotifyStatus = typeof SpotifyStatus.Type

/**
 * When Enrichment runs (#54, story 27). `automatic` as files arrive, `on open` when the user opens the
 * Inbox, and `manual` only when the user asks. Until then a track waits.
 */
export const ENRICHMENT_MODES = ["automatic", "on open", "manual"] as const
export const EnrichmentMode = Schema.Literals(ENRICHMENT_MODES)
export type EnrichmentMode = typeof EnrichmentMode.Type

/** How this vault is enriched. */
export const EnrichmentStatus = Schema.Struct({
  mode: EnrichmentMode,
  /**
   * The Inbox tracks that wait for the user to ask for Enrichment, as the mode doesn't run it by itself.
   * Always empty when automatic.
   */
  waiting: Schema.Array(Schema.String),
})
export type EnrichmentStatus = typeof EnrichmentStatus.Type

/** One thing Muse asked Beatport, as it starts and again as it ends. */
export const BeatportRequest = Schema.Struct({
  id: Schema.String,
  ask: Schema.Literals(["sign in", "track", "isrc", "search", "cover"]),
  /** The track ID, ISRC, search or username asked about. Empty for a cover. */
  about: Schema.String,
  state: Schema.Literals(["asking", "done", "failed"]),
  /** How many tracks or covers came back, once done. */
  found: Schema.NullOr(Schema.Number),
  /** What went wrong, once failed. */
  problem: Schema.NullOr(Schema.String),
})
export type BeatportRequest = typeof BeatportRequest.Type

export const Cover = Schema.Struct({ mime: Schema.String, bytes: Schema.Uint8Array })

/** Largest image file the UI may send for a cover. */
export const MAX_COVER_BYTES = 25_000_000

/**
 * `duplicate` and `replace` are Muse's own doing. `keep` is the user turning a swap down. `trash` sends an Unplayable
 * file to the OS Trash, which only the Trash can put back. `link` and `separate` answer a Version link card. `conflict`
 * keeps one version of a Sync conflict.
 */
export const Action = Schema.Literals([
  "approve",
  "unprocess",
  "set cover",
  "edit",
  "match",
  "duplicate",
  "replace",
  "restore",
  "keep",
  "trash",
  "link",
  "separate",
  "conflict",
])
export type Action = typeof Action.Type

/** One thing Muse did, as History shows it. */
export const HistoryEntry = Schema.Struct({
  id: Schema.String,
  /** ISO 8601, UTC. */
  at: Schema.String,
  action: Action,
  /** Where the file was, and where the action put it. The same for a tag write. */
  from: Schema.String,
  to: Schema.String,
  /** Where the Keeper was that this sent to Cold storage. */
  replaced: Schema.NullOr(Schema.String),
  state: Schema.Literals(["done", "undone", "failed"]),
  /** Why it failed. */
  reason: Schema.NullOr(Schema.String),
  undoable: Schema.Boolean,
})
export type HistoryEntry = typeof HistoryEntry.Type

export const SwapChoice = Schema.Literals(["swap", "keep"])
export type SwapChoice = typeof SwapChoice.Type

/** Which version of a Sync conflict to keep. Either way it ends up at the original's path. */
export const ConflictChoice = Schema.Literals(["original", "copy"])
export type ConflictChoice = typeof ConflictChoice.Type

/** What a move did: the file's new path, and the Journal entry that undoes it. */
export const Moved = Schema.Struct({ path: Schema.String, entry: Schema.String })
export type Moved = typeof Moved.Type

const MoveError = Schema.Union([NotReady, NotWriter, NameTaken, ChangeFailed])

/** What approving several did. They are undone together, by `batch`, or one at a time. */
export const ApprovedAll = Schema.Struct({
  batch: Schema.String,
  approved: Schema.Array(Moved),
  refused: Schema.Array(Schema.Struct({ path: Schema.String, error: MoveError })),
})
export type ApprovedAll = typeof ApprovedAll.Type

/** The last of the actions an undo reversed, how many there were, and what could not be reversed with them. */
export const Undone = Schema.Struct({
  ...HistoryEntry.fields,
  count: Schema.Number,
  /** What they were approved in, when there can be several. */
  batch: Schema.NullOr(Schema.String),
  refused: Schema.Array(Schema.Struct({ path: Schema.String, error: MoveError })),
})
export type Undone = typeof Undone.Type

/** Whether this machine may change the vault, and who may if not (ADR-0020). */
export const WriterStatus = Schema.Struct({
  role: Schema.Literals(["writer", "reader"]),
  /** This machine was away too long and is waiting to hear whether another took over. */
  resuming: Schema.Boolean,
  /** Null on the Writer, when nobody holds the lock, or when it can't be read. */
  holder: Schema.NullOr(Schema.Struct({ name: Schema.String, thisMachine: Schema.Boolean })),
  /** ISO 8601, UTC. */
  lastCheckIn: Schema.NullOr(Schema.String),
  canTakeOver: Schema.Boolean,
})
export type WriterStatus = typeof WriterStatus.Type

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
  /** Who may change the vault, then again after every change. Null until a vault is open. */
  Rpc.make("WatchWriter", { success: Schema.NullOr(WriterStatus), stream: true }),
  /** Makes this machine the Writer. Refused while another one is checking in. */
  Rpc.make("TakeOver", { error: Schema.Union([NotReady, WriterBusy, ChangeFailed, VaultUnavailable]) }),
  /** Checks, renames and moves one Ready track into the Library. */
  Rpc.make("Approve", {
    payload: { path: Schema.String },
    success: Moved,
    error: MoveError,
  }),
  /** Approves each of these, the best format first. One that can't be doesn't stop the rest. */
  Rpc.make("ApproveAll", {
    payload: { paths: Schema.Array(Schema.String) },
    success: ApprovedAll,
    error: Schema.Union([NotReady, NotWriter]),
  }),
  /** Answers whether to swap a Keeper that may be in rekordbox. Keeping it moves the Inbox file to Cold storage. */
  Rpc.make("ResolveCard", {
    /** `keeper` is what the card showed. A swap is refused when that has changed. */
    payload: { path: Schema.String, choice: SwapChoice, keeper: InboxKeeper },
    success: Moved,
    error: MoveError,
  }),
  /**
   * Answers a Version link card. `link` makes the WIP a newer Version of the one the card showed: once it has every
   * Required field it becomes the Keeper, and the old Version goes to Cold storage, asking first if rekordbox may have
   * it. `separate` keeps them as two Works. Refused when the card would show another Version now.
   */
  Rpc.make("ResolveVersion", {
    payload: { path: Schema.String, choice: VersionChoice, version: Schema.String },
    success: Moved,
    error: MoveError,
  }),
  /**
   * Answers a Sync conflict card. The version kept is at the original's path afterwards, and the other is in Cold
   * storage. `conflict` is what the card showed, and the answer is refused when that has changed.
   */
  Rpc.make("ResolveConflict", {
    payload: { path: Schema.String, keep: ConflictChoice, conflict: SyncConflict },
    success: Moved,
    error: MoveError,
  }),
  /** Moves a Library track back to its Source's Inbox folder. */
  Rpc.make("Unprocess", {
    payload: { path: Schema.String },
    success: Moved,
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /**
   * Moves an Unplayable Inbox file to the OS Trash, never deleting it. The UI asks the user first. Muse can't undo it:
   * Finder's Put Back can.
   */
  Rpc.make("TrashUnplayable", {
    payload: { path: Schema.String },
    success: Schema.Struct({ entry: Schema.String }),
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /** The bytes of an audio file in the Inbox, Library or Cold storage, in pieces, for the quick preview. */
  Rpc.make("ReadAudio", {
    payload: { path: Schema.String },
    success: Schema.Uint8Array,
    error: NotReady,
    stream: true,
  }),
  /** Moves a file from Cold storage to its Source's Inbox folder. */
  Rpc.make("Restore", {
    payload: { path: Schema.String },
    success: Moved,
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /** Everything in Cold storage, then again after every change. */
  Rpc.make("WatchColdStorage", { success: Schema.Array(ColdTrack), stream: true }),
  /** Every file in the Library that has been read, then again after every change. */
  Rpc.make("WatchLibrary", { success: Schema.Array(LibraryTrack), stream: true }),
  /**
   * A Library track as the inspector shows it, with its Origins, then again after every change. Null when nothing
   * of the Library has been read at that path. Its Inbox-only parts (lane, match, keeper) are left empty.
   */
  Rpc.make("WatchLibraryTrack", {
    payload: { path: Schema.String },
    success: Schema.NullOr(InboxTrack),
    stream: true,
  }),
  /** The Macs that share their rekordbox status, then again after every change. */
  Rpc.make("WatchRekordboxMacs", { success: Schema.Array(RekordboxMac), stream: true }),
  /** Drops what another Mac shared. One that still runs Muse shares it again. */
  Rpc.make("ForgetMac", {
    payload: { id: Schema.String },
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /** Makes an image the cover of an Inbox or Library track. */
  Rpc.make("SetCover", {
    payload: { path: Schema.String, image: Schema.Uint8Array },
    error: Schema.Union([NotReady, NotWriter, CoverRejected, ChangeFailed]),
  }),
  /** Changes tags of an Inbox or Library track, in place. They are the user's from then on. Null when nothing is different. */
  Rpc.make("EditTags", {
    payload: { path: Schema.String, edits: TagEdits },
    success: Schema.NullOr(Schema.Struct({ entry: Schema.String })),
    error: Schema.Union([NotReady, NotWriter, EditRejected, ChangeFailed]),
  }),
  /** Gives a tag the value another Origin has for it. Null when it has that value already. */
  Rpc.make("UseValue", {
    payload: { path: Schema.String, field: TagField, origin: Origin },
    success: Schema.NullOr(Schema.Struct({ entry: Schema.String })),
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /**
   * Answers a Pick a match or No match card. Null for none of them: the track keeps the match it has, or else its own
   * tags. Off a card, null drops the match.
   */
  Rpc.make("ResolveMatch", {
    payload: { path: Schema.String, id: Schema.NullOr(Schema.String) },
    success: Schema.Struct({ entry: Schema.String }),
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /** Searches Beatport and offers what it finds on a Pick a match card. Returns how many that is. */
  Rpc.make("FindMatches", {
    payload: { path: Schema.String, text: Schema.String },
    success: Schema.Number,
    error: Schema.Union([NotReady, NotWriter, CatalogFailed, ChangeFailed]),
  }),
  /** This machine's Beatport account, then again after every change. */
  Rpc.make("WatchBeatport", { success: BeatportStatus, stream: true }),
  /** Everything Muse asks Beatport from now on, as it starts and as it ends. */
  Rpc.make("WatchBeatportRequests", { success: BeatportRequest, stream: true }),
  /** How this vault is enriched, then again after every change. */
  Rpc.make("WatchEnrichment", { success: EnrichmentStatus, stream: true }),
  /** Changes when Enrichment runs, for this vault. */
  Rpc.make("SetEnrichmentMode", {
    payload: { mode: EnrichmentMode },
    error: Schema.Union([NotReady, NotWriter, ChangeFailed]),
  }),
  /** The user's genres and the Beatport genres mapped to them, then again after every change. */
  Rpc.make("WatchGenres", { success: Genres, stream: true }),
  /**
   * Replaces the user's genre list. Spelling is kept as typed; one that differs only in case from another is dropped.
   * Mappings to a genre that is no longer on it are dropped too.
   */
  Rpc.make("SetGenres", {
    payload: { genres: Schema.Array(Schema.String) },
    error: Schema.Union([NotReady, NotWriter, GenreRejected, ChangeFailed]),
  }),
  /**
   * Maps a Beatport genre to one of the user's, for every track from then on. Null forgets the mapping. With `add`, a
   * genre that isn't on the list yet is added to it in the same change.
   */
  Rpc.make("MapGenre", {
    payload: { beatport: Schema.String, genre: Schema.NullOr(Schema.String), add: Schema.optionalKey(Schema.Boolean) },
    error: Schema.Union([NotReady, NotWriter, GenreRejected, ChangeFailed]),
  }),
  /** Enriches every track in the Inbox that hasn't been, whatever the mode. */
  Rpc.make("EnrichNow", { error: Schema.Union([NotReady, NotWriter]) }),
  /** The user has opened the Inbox, which is when Enrichment runs `on open`. */
  Rpc.make("OpenedInbox", {}),
  /** Signs in and keeps the sign-in, but not the password, in the Keychain. */
  Rpc.make("SignIn", {
    payload: { username: Schema.String, password: Schema.String },
    error: SignInFailed,
  }),
  Rpc.make("SignOut", { error: SignInFailed }),
  /** This machine's connection to Spotify, then again after every change. */
  Rpc.make("WatchSpotify", { success: SpotifyStatus, stream: true }),
  /** Checks a Spotify app's credentials with Spotify and keeps them in the Keychain. */
  Rpc.make("ConnectSpotify", {
    payload: { clientId: Schema.String, secret: Schema.String },
    error: SignInFailed,
  }),
  Rpc.make("DisconnectSpotify", { error: SignInFailed }),
  /** Reverses one action, all that were approved in one go, or whichever of those was last. */
  Rpc.make("Undo", {
    /** A Journal entry or a batch. */
    payload: { entry: Schema.NullOr(Schema.String) },
    success: Undone,
    error: MoveError,
  }),
  /** Recent actions, newest first, then again after every change. */
  Rpc.make("WatchHistory", { success: Schema.Array(HistoryEntry), stream: true }),
  /** An Inbox or Library track's cover, or a small version of it. */
  Rpc.make("GetCover", {
    payload: { path: Schema.String, size: Schema.Literals(["small", "full"]) },
    success: Schema.NullOr(Cover),
  }),
) {}
