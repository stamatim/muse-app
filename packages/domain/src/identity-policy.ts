import { explainKeeper, keeperScore } from "./keeper.ts"
import type { ProbeSnapshot } from "./types.ts"

export const SAME_WORK_THRESHOLD = 0.85
export const NEAR_MISS_THRESHOLD = 0.7

export type WorkComparison = {
  same: boolean
  similarity: number
}

export type NearMiss = {
  path: string
  candidate: string
  similarity: number
}

export type IdentityDecision =
  | { kind: "accept" }
  | { kind: "unplayable" }
  | {
      kind: "reject-same-format"
      keepPath: string
      dropPath: string
      reason: string
      keepScore: number
      dropScore: number
    }
  | {
      kind: "demote-loser"
      keeperPath: string
      loserPath: string
      reason: string
      keepScore: number
      dropScore: number
    }

export const classifyComparison = (comparison: WorkComparison): "same" | "near-miss" | "different" => {
  if (comparison.same || comparison.similarity >= SAME_WORK_THRESHOLD) return "same"
  if (comparison.similarity >= NEAR_MISS_THRESHOLD) return "near-miss"
  return "different"
}

export const decideIdentity = (
  incoming: ProbeSnapshot,
  existing: ProbeSnapshot | null,
): IdentityDecision => {
  if (!incoming.playable) return { kind: "unplayable" }
  if (!existing) return { kind: "accept" }
  if (incoming.path === existing.path) return { kind: "accept" }
  const incomingScore = keeperScore(incoming)
  const existingScore = keeperScore(existing)
  if (incoming.format === existing.format) {
    const takeIncoming = incomingScore > existingScore
    const keep = takeIncoming ? incoming : existing
    const drop = takeIncoming ? existing : incoming
    return {
      kind: "reject-same-format",
      keepPath: keep.path,
      dropPath: drop.path,
      reason: explainKeeper(keep, drop),
      keepScore: keeperScore(keep),
      dropScore: keeperScore(drop),
    }
  }
  const takeIncoming = incomingScore >= existingScore
  const keep = takeIncoming ? incoming : existing
  const drop = takeIncoming ? existing : incoming
  return {
    kind: "demote-loser",
    keeperPath: keep.path,
    loserPath: drop.path,
    reason: explainKeeper(keep, drop),
    keepScore: keeperScore(keep),
    dropScore: keeperScore(drop),
  }
}
