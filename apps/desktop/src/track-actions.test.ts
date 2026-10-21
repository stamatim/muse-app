import { describe, expect, test } from "bun:test"
import type { TrackRecord } from "@muse/domain"

import {
  actionsForTracks,
  bulkFailureDetail,
  bulkTrashTitle,
  ingestUrlLooksValid,
  selectionSummary,
  summarizeBulk,
} from "./track-actions.ts"

const track = (overrides: Partial<TrackRecord>): TrackRecord =>
  ({
    identity: "id",
    path: "/vault/inbox/a.wav",
    format: "wav",
    room: "inbox",
    processed: false,
    keeper: true,
    playable: true,
    durationSecs: 12,
    sampleRate: 44100,
    channels: 2,
    bitsPerSample: 16,
    codec: "pcm",
    fingerprint: [],
    fields: {},
    mtimeMs: 0,
    size: 1,
    hasCover: false,
    ...overrides,
  }) as TrackRecord

describe("track actions", () => {
  test("a single inbox track can play, process, identify, and trash", () => {
    const actions = actionsForTracks([track({})])
    const byId = Object.fromEntries(actions.map((item) => [item.id, item]))
    expect(byId.play?.enabled).toBe(true)
    expect(byId["play-next"]?.enabled).toBe(true)
    expect(byId["add-queue"]?.enabled).toBe(true)
    expect(byId.process?.enabled).toBe(true)
    expect(byId["dj-on"]?.enabled).toBe(false)
    expect(byId.cold?.enabled).toBe(true)
  })

  test("bulk DJ and cold respect room and processed", () => {
    const actions = actionsForTracks([
      track({ path: "/a", processed: true, room: "collection" }),
      track({ path: "/b", processed: true, room: "dj" }),
    ])
    const byId = Object.fromEntries(actions.map((item) => [item.id, item]))
    expect(byId.play?.enabled).toBe(false)
    expect(byId["dj-on"]?.enabled).toBe(true)
    expect(byId["dj-off"]?.enabled).toBe(true)
    expect(byId.process?.enabled).toBe(false)
  })

  test("selection and bulk copy stay countable", () => {
    expect(selectionSummary(1)).toBe("1 selected")
    expect(selectionSummary(3)).toBe("3 selected")
    expect(bulkTrashTitle(3)).toBe("Move 3 files to Trash?")
    expect(summarizeBulk("Processed", 3, 0)).toBe("3 tracks processed")
    expect(summarizeBulk("Moved to cold storage", 1, 0)).toBe("1 track moved to cold storage")
    expect(summarizeBulk("Processed", 2, 1)).toBe("2 tracks processed, 1 failed")
    expect(summarizeBulk("Processed", 0, 2)).toBe("2 tracks failed. Try again.")
    expect(summarizeBulk("Identified", 0, 0)).toBe("Nothing to change")
  })

  test("a bulk failure names the track and a way to recover", () => {
    expect(bulkFailureDetail(track({ title: "Alpha" }), "/v/inbox/a.wav", new Error("Permission denied."))).toBe(
      "Alpha: Permission denied. Try again, or Rebuild if the list looks stale.",
    )
    // No record (already gone from the cache): fall back to the file name.
    expect(bulkFailureDetail(null, "/v/inbox/b.wav", "Disk full. Check free space.")).toBe("b.wav: Disk full. Check free space.")
  })

  test("ingest URL needs an http(s) scheme", () => {
    expect(ingestUrlLooksValid("https://soundcloud.com/x")).toBe(true)
    expect(ingestUrlLooksValid("  http://example.com/a  ")).toBe(true)
    expect(ingestUrlLooksValid("soundcloud.com/x")).toBe(false)
    expect(ingestUrlLooksValid("")).toBe(false)
  })
})
