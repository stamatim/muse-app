import { describe, expect, test } from "bun:test"

import { nearMissToastTitle, roomCaption } from "./room-caption.ts"

describe("room captions", () => {
  test("each room has its own next step, not the inbox ingest line", () => {
    expect(roomCaption("inbox")).toContain("Identify to resolve keepers")
    expect(roomCaption("collection")).toContain("Processed keepers")
    expect(roomCaption("dj")).toContain("DJ folder")
    expect(roomCaption("cold")).toContain("Same-format losers")
  })
})

describe("near-miss toast copy", () => {
  test("names the decision the review card just took", () => {
    expect(nearMissToastTitle("same")).toBe("Marked as the same work")
    expect(nearMissToastTitle("distinct")).toBe("Kept both tracks")
    expect(nearMissToastTitle("dismiss")).toBe("Review dismissed")
  })
})
