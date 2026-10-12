import { describe, expect, test } from "bun:test"

import {
  decideNearMiss,
  pendingNearMisses,
  shouldReportNearMiss,
  upsertNearMiss,
} from "./near-miss.ts"

const pair = {
  path: "/inbox/edit.wav",
  candidate: "/inbox/master.wav",
  similarity: 0.78,
  reason: "Possible match",
  status: "pending" as const,
}

describe("near-miss decisions", () => {
  test("pending pairs stay visible; reviewed pairs do not re-flag", () => {
    expect(shouldReportNearMiss([], pair)).toBe(true)
    const stored = upsertNearMiss([], pair)
    expect(pendingNearMisses(stored)).toHaveLength(1)
    const distinct = decideNearMiss(stored, pair, "distinct")
    expect(pendingNearMisses(distinct)).toHaveLength(0)
    expect(shouldReportNearMiss(distinct, pair)).toBe(false)
    expect(shouldReportNearMiss(decideNearMiss(stored, pair, "dismiss"), pair)).toBe(false)
    expect(shouldReportNearMiss(decideNearMiss(stored, pair, "same"), pair)).toBe(false)
  })

  test("upsert replaces the same pair regardless of path order", () => {
    const flipped = {
      ...pair,
      path: pair.candidate,
      candidate: pair.path,
      similarity: 0.81,
    }
    const next = upsertNearMiss([pair], flipped)
    expect(next).toHaveLength(1)
    expect(next[0]?.similarity).toBe(0.81)
  })
})
