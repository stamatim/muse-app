import { describe, expect, test } from "@effect/vitest"

import { explainKeeper, keeperScore } from "../keeper.ts"
import type { ProbeSnapshot } from "../types.ts"

const base = (overrides: Partial<ProbeSnapshot> = {}): ProbeSnapshot => ({
  path: "/tmp/a.wav",
  playable: true,
  fingerprint: [1],
  identityHint: "x",
  format: "wav",
  codec: "pcm",
  sampleRate: 44100,
  channels: 2,
  bitsPerSample: 16,
  durationSecs: 180,
  tags: { hasCover: false },
  ...overrides,
})

describe("keeper score", () => {
  test("does not always prefer wav over a tagged m4a with art", () => {
    const wav = base({
      path: "/tmp/a.wav",
      format: "wav",
      tags: { hasCover: false, title: "x" },
    })
    const m4a = base({
      path: "/tmp/a.m4a",
      format: "m4a",
      codec: "aac",
      tags: {
        hasCover: true,
        title: "Night Bus",
        artist: "Dusk",
        album: "Demos",
        remixer: "A Friend",
        label: "Workshop",
      },
    })
    expect(keeperScore(m4a)).toBeGreaterThan(keeperScore(wav))
    const reason = explainKeeper(m4a, wav)
    expect(reason).toContain("Kept a.m4a")
    expect(reason).toContain("over a.wav")
    expect(reason).toContain("cover art")
  })
})
