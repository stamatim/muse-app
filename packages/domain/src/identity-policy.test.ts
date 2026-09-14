import { describe, expect, test } from "bun:test"

import { decideIdentity } from "./identity-policy.ts"
import type { ProbeSnapshot } from "./types.ts"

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
    }
  })
})
