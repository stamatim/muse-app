import type { Room } from "@muse/domain"

export type LibraryView = Room | "settings"

export const roomEmptyTitle = (view: LibraryView): string => {
  if (view === "inbox") return "Inbox is empty"
  if (view === "collection") return "Nothing in collection"
  if (view === "dj") return "DJ library is empty"
  if (view === "cold") return "Cold storage is empty"
  return "Nothing here"
}

export const roomEmptyDetail = (view: LibraryView): string => {
  if (view === "inbox") return "Drop audio into the vault inbox, or paste a URL above."
  if (view === "collection") return "Identify keepers in Inbox, then mark them processed."
  if (view === "dj") return "Open a processed track and turn on DJ library."
  if (view === "cold") return "Identify sends same-format losers here. They stay on disk."
  return "Choose a room in the sidebar."
}

export const searchEmptyTitle = (query: string): string => {
  const trimmed = query.trim()
  return trimmed ? `No matches for “${trimmed}”` : "No matches"
}

export const searchEmptyDetail = (): string => "Clear search to see every track in this room."

export const recoverStatus = (message: string): string => {
  const text = message.trim()
  if (!text) return "Something failed. Try again."
  if (/try again|check |type |choose |open |rebuild|identify/i.test(text)) return text
  return `${text} Try again, or Rebuild if the list looks stale.`
}

export const folderPickHint = (): string =>
  "Folder picker was cancelled or isn’t available. Type the path, then Open vault."

export const inboxRefreshFail = (): string =>
  "Couldn’t refresh inbox. Identify or Rebuild if the list looks stale."

export const inspectorShortcutLabel = (open: boolean): string =>
  open ? "Hide metadata (⌘I)" : "Show metadata (⌘I)"

export const ingestUrlHint = (): string => "Paste a full http(s) URL. yt-dlp needs the whole link."

export const statusAnnounce = (error: string | null, toast: string | null, status: string): string =>
  error ?? toast ?? status

export const draftDirty = (current: Record<string, string>, next: Record<string, string>): boolean => {
  const keys = new Set([...Object.keys(current), ...Object.keys(next)])
  for (const key of keys) {
    if ((current[key] ?? "") !== (next[key] ?? "")) return true
  }
  return false
}
