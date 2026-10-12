import { describe, expect, test } from "bun:test"

import { COVER_NOTE_EMBEDDED, formatIdentifySummary, formatIngestStatus } from "@muse/domain"

import { formatProgress, identifyStatus, inboxRefreshNote, nextStatusAfterRefresh, progressRatio } from "./job-status.ts"

describe("job status", () => {
  test("identify summary stays in the requested shape", () => {
    const summary = identifyStatus(
      {
        identified: ["a", "b"],
        rejectedSameFormat: ["c"],
        unplayable: [],
        demotedToCold: [],
        nearMisses: [],
        notes: [],
      },
      2,
    )
    expect(summary).toBe("Identified 2, 1 duplicates, 2 left")
    expect(formatIdentifySummary({
      identified: ["a"],
      rejectedSameFormat: [],
      unplayable: ["x"],
      demotedToCold: ["y"],
      nearMisses: [{ path: "/a", candidate: "/b", similarity: 0.78 }],
      notes: ["Possible match"],
    }, 1)).toBe("Identified 1, 0 duplicates, 1 left · 1 unplayable · 1 cold · 1 to review")
  })

  test("progress is visible for long jobs", () => {
    expect(formatProgress("Identifying", { done: 3, total: 12 })).toBe("Identifying 3/12")
    expect(formatProgress("Rebuilding", { done: 0, total: 0 })).toBe("Rebuilding")
    expect(progressRatio(3, 12)).toBeCloseTo(0.25)
    expect(progressRatio(0, 0)).toBe(0)
    expect(progressRatio(9, 3)).toBe(1)
    expect(progressRatio(Number.NaN, 10)).toBe(0)
  })

  test("inbox refresh notes only fire when the room changed", () => {
    expect(
      inboxRefreshNote({ mode: "incremental", added: 0, updated: 0, removed: 0, unchanged: 4, probed: 0 }),
    ).toBeNull()
    expect(
      inboxRefreshNote({ mode: "incremental", added: 2, updated: 1, removed: 0, unchanged: 0, probed: 3 }),
    ).toBe("Inbox · 2 new · 1 changed")
  })

  test("ingest status includes the cover note", () => {
    expect(formatIngestStatus({ coverNote: COVER_NOTE_EMBEDDED })).toBe(`Downloaded · ${COVER_NOTE_EMBEDDED}`)
  })

  test("identify result is not wiped by a later inbox refresh", () => {
    const identified = "Identified 3, 1 duplicates, 3 left"
    expect(nextStatusAfterRefresh(identified, "Inbox · 1 new")).toBe(identified)
    expect(nextStatusAfterRefresh("Downloaded · Cover art embedded", "Inbox · 1 new")).toBe(
      "Downloaded · Cover art embedded",
    )
    expect(nextStatusAfterRefresh("Ready", "Inbox · 1 new")).toBe("Inbox · 1 new")
    expect(nextStatusAfterRefresh(identified, null)).toBe(identified)
  })
})
