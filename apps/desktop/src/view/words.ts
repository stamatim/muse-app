import { type HistoryEntry, type InboxTrack, type MissingField, SOURCES, type WriterStatus } from "@muse/contract"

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

/** What to tell the user about an error from the domain. */
export const errorText = (error: unknown): string => {
  const { _tag, reason, taken, holder } = (error ?? {}) as {
    _tag?: string
    reason?: unknown
    taken?: string
    holder?: string | null
  }
  if (_tag === "CoverRejected") return COVER_REJECTED[reason as keyof typeof COVER_REJECTED]
  if (_tag === "NameTaken") return `${taken?.replace(/^Library\//, "")} is already in the Library.`
  if (_tag === "ChangeFailed") return `Nothing moved. ${String(reason)}`
  if (_tag === "NotWriter") return "Muse is read-only on this Mac."
  if (_tag === "WriterBusy") return `${holder ?? "Another Mac"} has checked in again. Quit Muse there first.`
  if (_tag === "VaultUnavailable") return String(reason)
  if (_tag === "NotReady") return String(reason)
  return "That didn’t work. Try again."
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

const ATTEMPTS = { approve: "Approve", unprocess: "Move back to the Inbox", "set cover": "Change cover" }
const ACTIONS = { approve: "Approved", unprocess: "Moved back to the Inbox", "set cover": "Cover changed" }

export const actionText = ({ action, state }: HistoryEntry): string => (state === "failed" ? ATTEMPTS : ACTIONS)[action]

export const undoneText = ({ action, from }: HistoryEntry): string =>
  ({
    approve: `${fileName(from)} is back in the Inbox`,
    unprocess: `${fileName(from)} is back in the Library`,
    "set cover": `${fileName(from)} has its old cover again`,
  })[action]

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
