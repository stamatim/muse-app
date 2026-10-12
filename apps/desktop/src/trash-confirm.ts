export type PendingTrash = {
  path: string
  paths: string[]
}

export type TrashDecision = {
  confirmed: boolean
  path: string | null
  paths: string[]
}

export const requestTrashConfirm = (path: string): PendingTrash => ({ path, paths: [path] })

export const requestTrashConfirmMany = (paths: string[]): PendingTrash => ({
  path: paths[0] ?? "",
  paths: [...paths],
})

/** Cancel, or a missing prompt, never confirms. Only an explicit confirm does. */
export const decideTrash = (
  pending: PendingTrash | null,
  choice: "confirm" | "cancel",
): TrashDecision => {
  if (!pending || choice === "cancel") {
    return { confirmed: false, path: pending?.path || null, paths: pending?.paths ?? [] }
  }
  return { confirmed: true, path: pending.path, paths: pending.paths }
}
