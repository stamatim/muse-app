import { describe, expect, test } from "@effect/vitest"

import { classifyComparison, decideIdentity } from "../identity-policy.ts"
import type { ProbeSnapshot } from "../types.ts"

const snap = (path: string, format: string, extras: Partial<ProbeSnapshot> = {}): ProbeSnapshot => ({
  path,
  playable: true,
  fingerprint: [1],
  identityHint: "same",
  pcmSha256: "same",
  format,
  codec: format,
  sampleRate: 44100,
  channels: 2,
  bitsPerSample: 16,
  durationSecs: 120,
  tags: { hasCover: false },
  ...extras,
})

describe("identity policy", () => {
  test("unplayable stays unplayable", () => {
    expect(decideIdentity(snap("/a.wav", "wav", { playable: false }), null).kind).toBe("unplayable")
  })

  test("first copy of a work is accepted", () => {
    expect(decideIdentity(snap("/inbox/a.wav", "wav"), null).kind).toBe("accept")
  })

  test("same format duplicate is rejected", () => {
    const decision = decideIdentity(snap("/inbox/b.wav", "wav"), snap("/collection/a.wav", "wav"))
    expect(decision.kind).toBe("reject-same-format")
    if (decision.kind === "reject-same-format") {
      expect(decision.reason).toContain("Kept")
      expect(decision.reason).toContain("a.wav")
    }
  })

  test("different format loser is demoted, not deleted", () => {
    const incoming = snap("/inbox/a.wav", "wav", {
      tags: { hasCover: true, title: "Night", artist: "Dusk" },
    })
    const existing = snap("/collection/a.m4a", "m4a", { tags: { hasCover: false, title: "Night" } })
    const decision = decideIdentity(incoming, existing)
    expect(decision.kind).toBe("demote-loser")
    if (decision.kind === "demote-loser") {
      expect(decision.keeperPath).toBe("/inbox/a.wav")
      expect(decision.loserPath).toBe("/collection/a.m4a")
      expect(decision.reason).toContain("Kept a.wav")
      expect(decision.reason).toContain("cover art")
    }
  })
})

describe("match classification", () => {
  test("near-miss sits between same-work and different", () => {
    expect(classifyComparison({ same: true, similarity: 1 })).toBe("same")
    expect(classifyComparison({ same: false, similarity: 0.9 })).toBe("same")
    expect(classifyComparison({ same: false, similarity: 0.78 })).toBe("near-miss")
    expect(classifyComparison({ same: false, similarity: 0.2 })).toBe("different")
  })
})
