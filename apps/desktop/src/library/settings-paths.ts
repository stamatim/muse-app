import type { ActionPhase } from "../action-state.ts"
import { ingestUrlLooksValid } from "../track-actions.ts"

/** Folder pickers return a trailing slash on some hosts; settings store the path without it. */
export const normalizePickedFolder = (path: string | null | undefined): string | null => {
  if (!path) return null
  return path.replace(/\/$/, "")
}

export const isVaultPathReady = (path: string | undefined | null): boolean => Boolean(path?.trim())

export const canOpenVault = (path: string | undefined | null, busy: boolean): boolean =>
  !busy && isVaultPathReady(path)

export const isFieldKeyReady = (key: string): boolean => Boolean(key.trim())

export const canSaveNewField = (key: string, busy: boolean): boolean => !busy && isFieldKeyReady(key)

export const canIngestUrl = (url: string, busy: boolean, phase: ActionPhase): boolean =>
  !busy && phase !== "processing" && ingestUrlLooksValid(url)

export const pathDraftValue = (
  draft: string | null | undefined,
  fallback: string | null | undefined,
): string => draft ?? fallback ?? ""
