import { join } from "node:path"
import { Effect } from "effect"
import { parse, stringify } from "yaml"

import { MuseFs } from "./fs.ts"
import type { NearMissMatch, ResolvedSettings } from "./types.ts"

export type NearMissDecision = "same" | "distinct" | "dismiss"

export type NearMissRecord = NearMissMatch & {
  reason: string
  status: "pending" | "same" | "distinct" | "dismissed"
}

export const nearMissStorePath = (settings: ResolvedSettings): string =>
  join(settings.museDir, "near-misses.yaml")

export const pairKey = (left: string, right: string): string =>
  [left, right].slice().sort().join("\0")

export const samePair = (left: NearMissMatch, right: NearMissMatch): boolean =>
  pairKey(left.path, left.candidate) === pairKey(right.path, right.candidate)

export const isReviewedPair = (record: NearMissRecord): boolean => record.status !== "pending"

export const upsertNearMiss = (
  records: readonly NearMissRecord[],
  incoming: NearMissRecord,
): NearMissRecord[] => {
  const next = records.filter((item) => !samePair(item, incoming))
  next.push(incoming)
  return next
}

export const decideNearMiss = (
  records: readonly NearMissRecord[],
  match: NearMissMatch,
  decision: NearMissDecision,
): NearMissRecord[] =>
  records.map((item) => {
    if (!samePair(item, match)) return item
    const status = decision === "same" ? "same" : decision === "distinct" ? "distinct" : "dismissed"
    return { ...item, status }
  })

export const pendingNearMisses = (records: readonly NearMissRecord[]): NearMissRecord[] =>
  records.filter((item) => item.status === "pending")

export const shouldReportNearMiss = (
  records: readonly NearMissRecord[],
  match: NearMissMatch,
): boolean => {
  const existing = records.find((item) => samePair(item, match))
  return !existing || existing.status === "pending"
}

const emptyStore = (): NearMissRecord[] => []

export const readNearMisses = (settings: ResolvedSettings) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    const path = nearMissStorePath(settings)
    if (!(yield* fs.exists(path))) return emptyStore()
    const raw = yield* fs.readText(path)
    const parsed = parse(raw) as { records?: NearMissRecord[] } | NearMissRecord[] | null
    const list = Array.isArray(parsed) ? parsed : parsed?.records
    if (!Array.isArray(list)) return emptyStore()
    return list.filter((item) => item && typeof item.path === "string" && typeof item.candidate === "string")
  })

export const writeNearMisses = (settings: ResolvedSettings, records: readonly NearMissRecord[]) =>
  Effect.gen(function* () {
    const fs = yield* MuseFs
    yield* fs.mkdirp(settings.museDir)
    yield* fs.writeText(nearMissStorePath(settings), stringify({ records }))
  })
