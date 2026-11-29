import { describe, expect, test } from "@effect/vitest"

import { applyLibraryFieldEdits, mergeLibraryFields } from "../library-fields.ts"
import type { TrackRecord } from "../types.ts"

const track = (overrides: Partial<TrackRecord> = {}): TrackRecord => ({
  identity: "/a.wav",
  path: "/a.wav",
  format: "wav",
  room: "inbox",
  processed: false,
  keeper: true,
  playable: true,
  hasCover: false,
  durationSecs: 1,
  sampleRate: 44100,
  channels: 2,
  bitsPerSample: 16,
  codec: "pcm",
  fingerprint: [],
  fields: {},
  mtimeMs: 1,
  size: 1,
  bpm: 120,
  musicalKey: "8A",
  bpmUserEdited: false,
  keyUserEdited: false,
  ...overrides,
})

describe("library field merge", () => {
  test("tag values win until the user edits", () => {
    const fromTags = mergeLibraryFields(undefined, { bpm: "128", key: "Am", hasCover: false })
    expect(fromTags.bpm).toBe(128)
    expect(fromTags.musicalKey).toBe("8A")
    expect(fromTags.bpmUserEdited).toBe(false)

    const kept = mergeLibraryFields(
      { bpm: 99, musicalKey: "5A", bpmUserEdited: true, keyUserEdited: true },
      { bpm: "140", key: "C", hasCover: false },
    )
    expect(kept.bpm).toBe(99)
    expect(kept.musicalKey).toBe("5A")
  })

  test("inspector edits stay in the database record", () => {
    const edited = applyLibraryFieldEdits(track(), { bpm: "128.5", key: "1m" })
    expect(edited.bpm).toBe(128.5)
    expect(edited.musicalKey).toBe("8A")
    expect(edited.bpmUserEdited).toBe(true)
    expect(edited.keyUserEdited).toBe(true)
  })

  test("empty inspector text clears the field and still counts as an edit", () => {
    const cleared = applyLibraryFieldEdits(track(), { bpm: "  ", key: "" })
    expect(cleared.bpm).toBeNull()
    expect(cleared.musicalKey).toBeNull()
    expect(cleared.bpmUserEdited).toBe(true)
    expect(cleared.keyUserEdited).toBe(true)
  })

  test("invalid inspector text leaves the stored value alone", () => {
    const same = applyLibraryFieldEdits(track(), { bpm: "fast", key: "banana" })
    expect(same.bpm).toBe(120)
    expect(same.musicalKey).toBe("8A")
    expect(same.bpmUserEdited).toBe(false)
    expect(same.keyUserEdited).toBe(false)
  })
})
