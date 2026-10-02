export type PendingTrash = {
  path: string
}

export type TrashDecision = {
  confirmed: boolean
  path: string | null
}

export const requestTrashConfirm = (path: string): PendingTrash => ({ path })

/** Cancel, or a missing prompt, never confirms. Only an explicit confirm does. */
export const decideTrash = (
  pending: PendingTrash | null,
  choice: "confirm" | "cancel",
): TrashDecision => {
  if (!pending || choice === "cancel") {
    return { confirmed: false, path: pending?.path ?? null }
  }
  return { confirmed: true, path: pending.path }
}
