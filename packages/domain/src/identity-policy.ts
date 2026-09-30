import { keeperScore } from "./keeper.ts"
import type { ProbeSnapshot } from "./types.ts"

export type IdentityDecision =
  | { kind: "accept" }
  | { kind: "unplayable" }
  | { kind: "reject-same-format"; keepPath: string; dropPath: string }
  | { kind: "demote-loser"; keeperPath: string; loserPath: string }

export const decideIdentity = (
  incoming: ProbeSnapshot,
  existing: ProbeSnapshot | null,
): IdentityDecision => {
  if (!incoming.playable) return { kind: "unplayable" }
  if (!existing) return { kind: "accept" }
  if (incoming.path === existing.path) return { kind: "accept" }
  if (incoming.format === existing.format) {
    const takeIncoming = keeperScore(incoming) > keeperScore(existing)
    return {
      kind: "reject-same-format",
      keepPath: takeIncoming ? incoming.path : existing.path,
      dropPath: takeIncoming ? existing.path : incoming.path,
    }
  }
  const takeIncoming = keeperScore(incoming) >= keeperScore(existing)
  return {
    kind: "demote-loser",
    keeperPath: takeIncoming ? incoming.path : existing.path,
    loserPath: takeIncoming ? existing.path : incoming.path,
  }
}
