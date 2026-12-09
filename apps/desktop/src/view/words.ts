import {
  type ApprovedAll,
  type BeatportRequest,
  type BeatportStatus,
  type ColdTrack,
  type ConflictChoice,
  type EnrichmentMode,
  type EnrichmentStatus,
  type HistoryEntry,
  type InboxKeeper,
  type InboxTrack,
  type MatchCandidate,
  MAX_TAG_LENGTH,
  type MissingField,
  type RekordboxMac,
  type RekordboxUse,
  SOURCES,
  type SpotifyStatus,
  type SyncConflict,
  type TagField,
  type Undone,
  type WriterStatus,
} from "@muse/contract"

/** In the order the inspector shows them. */
export const FIELD_NAMES: Record<TagField, string> = {
  title: "Title",
  artist: "Artist",
  albumArtist: "Album artist",
  album: "Album",
  genres: "Genre",
  remixer: "Remixer",
  label: "Label",
  catalogNumber: "Catalog",
  isrc: "ISRC",
  date: "Date",
}

const ROOM = new RegExp(`^Inbox/(?:${SOURCES.join("|")})?/?`, "i")

export const trackName = (track: InboxTrack): string =>
  track.tags.title ? [track.tags.artist, track.tags.title].filter(Boolean).join(" - ") : track.fileName

/** Where the file sits inside its Source's folder. */
export const placeInInbox = (track: InboxTrack): string => track.path.replace(ROOM, "")

const missingText = ({ field, reason }: MissingField): string => {
  if (field !== "Cover") return field
  return { missing: "a cover", "too small": "a cover of at least 500 px", unreadable: "a readable cover" }[reason]
}

export const missingSentence = (missing: readonly MissingField[]): string =>
  new Intl.ListFormat("en").format(missing.map(missingText))

/** The Missing field card's badge. */
export const missingBadge = (missing: readonly MissingField[]): string => {
  const [only, ...rest] = missing
  if (!only || rest.length > 0) return "Missing fields"
  if (only.field === "Cover" && only.reason !== "missing") return `Cover ${only.reason}`
  return `Missing ${only.field === "ISRC" ? "ISRC" : only.field.toLowerCase()}`
}

export const duration = (secs: number): string => {
  const whole = Math.round(secs)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

const COVER_REJECTED = {
  "too small": "That image is under 500 px. Use a larger one.",
  unreadable: "Muse can’t read that as an image.",
  "too large": "That image file is over 25 MB.",
}

const NOT_YOURS = "That genre isn’t on your list. Add it in Settings first."

const EDIT_REJECTED = {
  "not a date": "Write the date as 2026, 2026-11 or 2026-11-30.",
  "too long": `That’s over ${MAX_TAG_LENGTH} characters. Use fewer.`,
  "not a genre of yours": NOT_YOURS,
}

const GENRE_REJECTED = {
  "too long": `A genre that long won’t fit in a tag. Keep it under ${MAX_TAG_LENGTH} characters.`,
  "not a genre of yours": NOT_YOURS,
}

const SIGN_IN_FAILED = {
  "wrong login": "Beatport doesn’t know that username and password.",
  unreachable: "Beatport can’t be reached. Check your connection and try again.",
  "not understood": "Beatport’s sign-in works differently now, so Muse can’t use it.",
  "not kept": "macOS didn’t let Muse use the Keychain.",
}

const CATALOG_FAILED = {
  unreachable: "Beatport can’t be reached right now.",
  "signed out": "Sign in to Beatport first.",
}

/** What to tell the user about an error from the domain. */
export const errorText = (error: unknown): string => {
  const { _tag, reason, taken, holder } = (error ?? {}) as {
    _tag?: string
    reason?: unknown
    taken?: string
    holder?: string | null
  }
  if (_tag === "CoverRejected") return COVER_REJECTED[reason as keyof typeof COVER_REJECTED]
  if (_tag === "EditRejected") return EDIT_REJECTED[reason as keyof typeof EDIT_REJECTED]
  if (_tag === "GenreRejected") return GENRE_REJECTED[reason as keyof typeof GENRE_REJECTED]
  if (_tag === "SignInFailed") return SIGN_IN_FAILED[reason as keyof typeof SIGN_IN_FAILED]
  if (_tag === "CatalogFailed") return CATALOG_FAILED[reason as keyof typeof CATALOG_FAILED]
  if (_tag === "NameTaken") {
    const [room] = (taken ?? "").split("/")
    return `${fileName(taken ?? "")} is already in ${room === "Library" ? "the Library" : room}.`
  }
  if (_tag === "ChangeFailed") return `Nothing moved. ${String(reason)}`
  if (_tag === "NotWriter") return "Muse is read-only on this Mac."
  if (_tag === "WriterBusy") return `${holder ?? "Another Mac"} has checked in again. Quit Muse there first.`
  if (_tag === "VaultUnavailable") return String(reason)
  if (_tag === "NotReady") return String(reason)
  return "That didn’t work. Try again."
}

/** Which card a track is on. Whatever is missing can wait until there is a match. */
export const cardBadge = (track: InboxTrack): string => {
  if (track.conflict) return "Sync conflict"
  if (track.version) return "Version link"
  if (track.swap) return swapBadge(track.swap)
  if (track.match?.state === "pick") return "Pick a match"
  return isUnmatched(track) ? "No match" : missingBadge(track.missing)
}

/** Neither catalog has it. Spotify's match is enough without Beatport's (#64). */
const isUnmatched = (track: InboxTrack): boolean => track.match?.state === "none" && track.spotify?.state !== "matched"

export const cardSentence = (track: InboxTrack): string | null => {
  if (track.conflict) return conflictSentence(track.conflict)
  if (track.version) return versionSentence(track)
  if (track.swap) return swapSentence(track)
  const needs = track.missing.length > 0 ? `${missingSentence(track.missing)}` : null
  if (track.match?.state === "pick") return "Beatport has something like it. Which one is it?"
  if (track.match?.state === "none" && track.spotify?.state === "matched") {
    return needs && `Beatport doesn’t have it, but Spotify does. Needs ${needs}.`
  }
  if (track.match?.state === "none") {
    return needs ? `Beatport doesn’t have it. Needs ${needs}.` : "Beatport doesn’t have it. Check its own tags."
  }
  return needs && `Needs ${needs}.`
}

/** What a Version link card asks. */
export const versionSentence = ({ version }: InboxTrack): string | null =>
  version &&
  `Is this a new Version of ${storedName({ ...version, fileName: fileName(version.path) })}? Linked, it replaces ${fileName(version.path)} in the Library, which goes to Cold storage.`

/** What tells one candidate from another. */
export const candidateDetail = ({ label, date, durationSecs }: MatchCandidate): string =>
  [label, date?.slice(0, 4), durationSecs === null ? null : duration(durationSecs)].filter(Boolean).join(" · ")

/** What turning down everything Beatport has comes to. Null when there is nothing to turn down. */
export const declineLabel = ({ match, state }: InboxTrack): string | null => {
  if (!match || state !== "read" || match.state === "declined") return null
  if (match.state === "pick") return match.track ? "Keep the match it has" : "None of these"
  return match.state === "matched" ? "Drop the match" : "Keep its own tags"
}

const FOUND_BY = {
  "track ID": "by its track ID",
  ISRC: "by ISRC",
  search: "by artist, title and length",
  you: "by you",
}

export const matchText = ({ match, state }: InboxTrack): string | null => {
  if (!match || state !== "read") return null
  if (match.state === "matched") return match.by && `Matched ${FOUND_BY[match.by]}`
  return {
    waiting: "Waiting for Enrichment",
    pick: "Pick one",
    none: "No match",
    declined: "Its own tags, without a match",
  }[match.state]
}

/** What Spotify has for a Downtify track, as the inspector says it. */
export const spotifyText = ({ spotify, state }: InboxTrack): string | null => {
  if (!spotify || state !== "read") return null
  if (spotify.state === "matched") return spotify.by && `Matched ${FOUND_BY[spotify.by]}`
  return spotify.state === "waiting" ? "Waiting for Enrichment" : "No match"
}

/** What is wrong with the Spotify connection, or nothing. */
export const spotifyProblem = ({ state, unreachable }: SpotifyStatus): string | null => {
  if (state === "refused") return "Spotify turned down your app. Downtify tracks wait until you connect it again."
  return state === "connected" && unreachable ? "Spotify can’t be reached. Downtify tracks wait until it can." : null
}

const CONNECT_FAILED = {
  "wrong login": "Spotify doesn’t know that client ID and secret.",
  unreachable: "Spotify can’t be reached. Check your connection and try again.",
  "not understood": "Spotify answered in a way Muse doesn’t understand.",
  "not kept": "macOS didn’t let Muse use the Keychain.",
}

/** Why connecting Spotify didn't work. */
export const connectError = (error: unknown): string => {
  const { _tag, reason } = (error ?? {}) as { _tag?: string; reason?: string }
  return _tag === "SignInFailed" ? CONNECT_FAILED[reason as keyof typeof CONNECT_FAILED] : errorText(error)
}

/** What is wrong with the Beatport account, or nothing. */
export const beatportProblem = ({ state, unreachable, fallback }: BeatportStatus): string | null => {
  if (state === "expired") return "Beatport signed you out. Tracks wait until you sign in again."
  if (state !== "signed in") return null
  if (unreachable) return "Beatport can’t be reached. Tracks wait until it can."
  return fallback ? "Beatport’s API isn’t answering, so Muse is reading its public pages instead." : null
}

/** How each Enrichment mode is named in a choice between them. */
export const ENRICHMENT_MODE_NAMES: Readonly<Record<EnrichmentMode, string>> = {
  automatic: "Enrich automatically",
  "on open": "Enrich when I open the Inbox",
  manual: "Enrich only when I ask",
}

/** Why tracks wait to be enriched, when it is for the user. */
export const enrichmentWait = ({ mode }: EnrichmentStatus, waiting: number): string | null => {
  if (mode === "automatic" || waiting === 0) return null
  const tracks = waiting === 1 ? "1 track waits" : `${waiting.toLocaleString("en")} tracks wait`
  return mode === "on open"
    ? `${tracks} for Enrichment, which runs when you open the Inbox.`
    : `${tracks} for Enrichment, which runs only when you ask.`
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

export const approvedAllText = (approved: ApprovedAll["approved"]): string => {
  const [only, ...rest] = approved
  return only && rest.length === 0
    ? `${fileName(only.path)} moved to the Library`
    : `${approved.length} tracks moved to the Library`
}

/** Why some of several weren't done. The first stands for the rest. */
export const refusedText = (refused: ApprovedAll["refused"]): string => {
  const [first, ...rest] = refused
  if (!first) return ""
  const name = fileName(first.path)
  const why = errorText(first.error)
  const left = rest.length === 0 ? "" : ` ${rest.length} more ${rest.length === 1 ? "was" : "were"} left too.`
  return `${name ? `${name}: ` : ""}${why}${left}`
}

const ATTEMPTS = {
  approve: "Approve",
  unprocess: "Move back to the Inbox",
  "set cover": "Change cover",
  edit: "Edit tags",
  match: "Change the match",
  duplicate: "Move Duplicate to Cold storage",
  replace: "Replace the Keeper",
  restore: "Restore from Cold storage",
  keep: "Keep the current file",
  trash: "Move to the Trash",
  link: "Link a new Version",
  separate: "Keep apart from a Version",
  conflict: "Keep one version of a Sync conflict",
}
const ACTIONS = {
  approve: "Approved",
  unprocess: "Moved back to the Inbox",
  "set cover": "Cover changed",
  edit: "Tags edited",
  match: "Match changed",
  duplicate: "Duplicate moved to Cold storage",
  replace: "Replaced the Keeper",
  restore: "Restored from Cold storage",
  keep: "Moved to Cold storage, kept the Keeper",
  trash: "Moved to the Trash",
  link: "Linked as a new Version",
  separate: "Kept apart from a Version",
  conflict: "Kept one version of a Sync conflict",
}

export const actionText = ({ action, state }: HistoryEntry): string => (state === "failed" ? ATTEMPTS : ACTIONS)[action]

/** What Muse did on its own, as it happens. */
export const automaticText = ({ action, from, to, replaced }: HistoryEntry): string =>
  action === "duplicate"
    ? `${fileName(from)} is a Duplicate and moved to Cold storage`
    : `${fileName(to)} replaced ${fileName(replaced ?? "")} in the Library`

export const undoneText = ({ action, from, to, replaced, count }: Undone): string => {
  if (count > 1) return `${count} tracks are back in the Inbox`
  if (action === "unprocess") return `${fileName(from)} is back in the Library`
  if (action === "set cover") return `${fileName(from)} has its old cover again`
  if (action === "edit") return `${fileName(from)} has its old tags again`
  if (action === "match") return `${fileName(from)} has the match it had before`
  if (action === "restore") return `${fileName(from)} is back in Cold storage`
  if (action === "separate") return `Muse asks again whether ${fileName(from)} is a new Version`
  if (action === "link" && from.startsWith("Inbox/") && !replaced) {
    return `Muse asks again whether ${fileName(from)} is a new Version`
  }
  if (action === "conflict") return `Both versions of ${fileName(replaced ?? to)} are back`
  return replaced
    ? `${fileName(from)} is back in the Inbox, ${fileName(replaced)} in the Library`
    : `${fileName(from)} is back in the Inbox`
}

/** What a Sync conflict card asks (#69). */
export const conflictSentence = ({ device, savedAt, isSameAudio }: SyncConflict): string => {
  const who = device ? `Another Mac (Syncthing device ${device})` : "Another Mac"
  const audio = isSameAudio ? "" : " Its audio is different too."
  return `${who} saved its own version of this file, at ${savedAt}.${audio} Keep one; the other goes to Cold storage.`
}

/** What keeping one version of a Sync conflict did. */
export const keptText = ({ original }: SyncConflict, keep: ConflictChoice): string =>
  keep === "original"
    ? `Kept ${fileName(original)}. The conflict copy is in Cold storage`
    : `The conflict copy is ${fileName(original)} now. The original is in Cold storage`

/** The Keeper a track has already, and what becomes of it. */
export const keeperSentence = ({ keeper, swap }: InboxTrack): string | null =>
  keeper && !swap
    ? `The same recording is in the Library as ${fileName(keeper.path)}. Once this one is approved, that file goes to Cold storage.`
    : null

const LIST = new Intl.ListFormat("en")

export const swapBadge = (swap: NonNullable<InboxTrack["swap"]>): string =>
  swap === "upgrade" ? "Upgrade available" : "Already in the Library"

/** The files that rekordbox has, or may have. */
const oldFiles = ({ path, rekordbox }: InboxKeeper): readonly string[] =>
  rekordbox.paths.length > 0 ? rekordbox.paths : [path]

/** A file that takes over the old one's name needs no relinking. */
const keepsName = (keeper: InboxKeeper, name: string | null): boolean =>
  oldFiles(keeper).every((path) => path === `Library/${name}`)

/** Why Muse asks before it swaps a Keeper. */
export const swapSentence = ({ keeper }: InboxTrack): string | null => {
  if (!keeper) return null
  const { state, machines, unreadable, behind } = keeper.rekordbox
  const files = oldFiles(keeper)
  const file = LIST.format(files.map(fileName))
  return state === "imported"
    ? `${file} ${files.length > 1 ? "are" : "is"} in rekordbox on ${LIST.format(machines)}, so a swap can lose its cues.`
    : unreadable.length > 0
      ? `${unreadableText(unreadable)}, so ${file} may have cues there.`
      : `${LIST.format(behind)} ${behind.length > 1 ? "haven’t" : "hasn’t"} checked in since ${file} came to the Library, so it may have cues there.`
}

/** What to do in rekordbox around a swap, in order. */
export const relinkSteps = ({ keeper, targetName }: InboxTrack): readonly string[] => {
  if (!keeper) return []
  const { state, machines } = keeper.rekordbox
  const where = state === "imported" ? `On ${LIST.format(machines)}` : "On each Mac that has it in rekordbox"
  const check =
    "Check the cues and beat grid. rekordbox may not reuse them for another file. Undo puts the old one back."
  if (keepsName(keeper, targetName)) {
    return ["Swap here. The new file gets the old one’s name, so there is nothing to relink.", `${where}: ${check}`]
  }
  return [
    "Swap here. The old file moves to Cold storage, so rekordbox shows the track as missing. Don’t import the new file.",
    `${where}, wait for Syncthing, then choose File > Display All Missing Files in rekordbox.`,
    `Select ${LIST.format(oldFiles(keeper).map(fileName))}, click Relocate and choose ${targetName} in the Library.`,
    check,
  ]
}

export const swappedText = (track: InboxTrack, path: string): string => {
  const use = track.keeper?.rekordbox
  const where = use?.state === "imported" ? ` on ${LIST.format(use.machines)}` : " where it has the old file"
  if (track.keeper && keepsName(track.keeper, fileName(path)))
    return `${fileName(path)} is the Keeper now. Check its cues in rekordbox.`
  return `${fileName(path)} is the Keeper now. Relink it in rekordbox${where}.`
}

export const rekordboxText = ({ state, machines }: RekordboxUse): string =>
  ({ imported: LIST.format(machines), clear: "", unknown: "unknown", checking: "checking" })[state]

/** Whether a Library track is in rekordbox, as the inspector says it. */
export const inRekordboxText = ({ state, machines }: RekordboxUse): string =>
  ({
    clear: "Not in rekordbox",
    imported: `On ${LIST.format(machines)}`,
    unknown: "Muse can’t tell",
    checking: "Checking",
  })[state]

/** When a Mac last said what its rekordbox has. */
export const macText = ({ thisMac, isReadable, lastCheckIn }: RekordboxMac, now: number): string => {
  const when = thisMac ? "This Mac" : lastCheckIn ? `Last checked in ${ago(lastCheckIn, now)}` : "Never checked in"
  return isReadable ? when : `${when}. Its rekordbox status can’t be read`
}

/** What can't be told, when a Mac's rekordbox can't be read. */
export const unreadableText = (machines: readonly string[]): string =>
  `rekordbox’s database can’t be read on ${LIST.format(machines)}`

export const coldSentence = ({ reason, keeper }: ColdTrack): string => {
  if (reason === "version") return "A newer Version replaced it in the Library"
  if (reason === "conflict") return "The version of a Sync conflict that wasn’t kept"
  if (keeper) return `${reason === "replaced" ? "Replaced by" : "Same recording as"} ${keeper.path}`
  if (reason === "duplicate") return "The file it was a Duplicate of isn’t in the Library now"
  return reason === "replaced" ? "What replaced it isn’t in the Library now" : "Not moved here by Muse"
}

export const storedName = (track: Pick<ColdTrack, "title" | "artist" | "fileName">): string =>
  track.title ? [track.artist, track.title].filter(Boolean).join(" - ") : track.fileName

const DAY = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
const TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

export const dayOf = (at: string): string => {
  const date = new Date(at)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return "Today"
  today.setDate(today.getDate() - 1)
  return date.toDateString() === today.toDateString() ? "Yesterday" : DAY.format(date)
}

export const timeOf = (at: string): string => TIME.format(new Date(at))

const AGO = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

const ago = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))
  if (minutes === 0) return "just now"
  if (minutes < 60) return AGO.format(-minutes, "minute")
  if (minutes < 60 * 24) return AGO.format(-Math.floor(minutes / 60), "hour")
  return AGO.format(-Math.floor(minutes / 60 / 24), "day")
}

export const readOnlyTitle = ({ resuming, holder, lastCheckIn, canTakeOver }: WriterStatus): string => {
  if (resuming) return "Checking whether another Mac took over"
  if (holder?.thisMachine) return "Read-only. Muse is already open on this Mac"
  if (holder && canTakeOver) return `Read-only. ${holder.name} has stopped checking in`
  if (holder) return `Read-only. ${holder.name} is making changes`
  return lastCheckIn ? "Read-only. Muse can’t tell who is making changes" : "Read-only. No Mac is making changes"
}

export const readOnlyDetail = ({ resuming, lastCheckIn, canTakeOver }: WriterStatus, now: number): string => {
  if (resuming) return "This Mac was away for a while. Muse carries on in about a minute if nobody did."
  if (!lastCheckIn) return "Make sure Syncthing is up to date first."
  const last = `Last checked in ${ago(lastCheckIn, now)}.`
  return canTakeOver ? `${last} Make sure Syncthing is up to date before you take over.` : last
}

const tracksFound = (found: number | null): string => (found === 1 ? "1 track" : `${found ?? 0} tracks`)

/** What a toast says while Muse asks Beatport something, and once it has its answer. */
export const beatportRequestText = ({ ask, about, state, found }: BeatportRequest): string => {
  if (state === "asking") {
    return {
      "sign in": `Signing in to Beatport as ${about}…`,
      track: `Asking Beatport for track ${about}…`,
      isrc: `Asking Beatport for ISRC ${about}…`,
      search: `Searching Beatport for “${about}”…`,
      cover: "Downloading a cover from Beatport…",
    }[ask]
  }
  if (state === "failed") {
    return {
      "sign in": "Couldn’t sign in to Beatport",
      track: `Couldn’t ask Beatport for track ${about}`,
      isrc: `Couldn’t ask Beatport for ISRC ${about}`,
      search: `Couldn’t search Beatport for “${about}”`,
      cover: "Couldn’t download the cover from Beatport",
    }[ask]
  }
  return {
    "sign in": `Signed in to Beatport as ${about}`,
    track: found ? `Beatport has track ${about}` : `Beatport has no track ${about}`,
    isrc: `Beatport has ${tracksFound(found)} with ISRC ${about}`,
    search: `Beatport found ${tracksFound(found)} for “${about}”`,
    cover: found ? "Downloaded the cover from Beatport" : "Beatport has no such cover",
  }[ask]
}
