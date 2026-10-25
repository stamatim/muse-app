import type { Room } from "@muse/domain"

export const roomCaption = (view: Room): string => {
  if (view === "inbox") {
    return "Files dropped in Finder show up here. Identify to resolve keepers. A download is not identity."
  }
  if (view === "collection") return "Processed keepers. Search and sort stay in this room."
  if (view === "dj") return "Tracks in the DJ folder. Toggle lives on a processed track."
  return "Same-format losers. They stay on disk."
}

export const nearMissToastTitle = (decision: "same" | "distinct" | "dismiss"): string => {
  if (decision === "same") return "Marked as the same work"
  if (decision === "distinct") return "Kept both tracks"
  return "Review dismissed"
}
