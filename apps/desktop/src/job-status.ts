import type { IdentityReport, IndexProgress, IndexSyncReport } from "@muse/domain"
import { formatIdentifySummary } from "@muse/domain"

export const INBOX_REFRESH_MS = 2500

export const formatProgress = (label: string, progress: IndexProgress): string =>
  progress.total > 0 ? `${label} ${progress.done}/${progress.total}` : label

export const progressRatio = (done: number, total: number): number => {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0
  return Math.min(1, Math.max(0, done / total))
}

export const identifyStatus = (report: IdentityReport, inboxRemaining: number): string =>
  formatIdentifySummary(report, inboxRemaining)

export const inboxRefreshNote = (report: IndexSyncReport): string | null => {
  if (report.added === 0 && report.removed === 0 && report.updated === 0) return null
  const bits: string[] = []
  if (report.added) bits.push(`${report.added} new`)
  if (report.updated) bits.push(`${report.updated} changed`)
  if (report.removed) bits.push(`${report.removed} gone`)
  return `Inbox · ${bits.join(" · ")}`
}

/** Keep an Identify summary visible when a later inbox refresh finds no reason to replace it. */
export const nextStatusAfterRefresh = (current: string, note: string | null): string => {
  if (!note) return current
  if (current.startsWith("Identified ") || current.startsWith("Downloaded")) return current
  return note
}
