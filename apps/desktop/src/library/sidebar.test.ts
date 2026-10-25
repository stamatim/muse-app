import { describe, expect, test } from "bun:test"

import { roomChangeStaysOnTrack } from "./sidebar.tsx"

describe("room change dirty-guard path", () => {
  const selected = { room: "inbox" } as { room: "inbox" }

  test("stays on the track when the room does not change", () => {
    expect(roomChangeStaysOnTrack("inbox", selected as never, "/a")).toBe("/a")
  })

  test("clears the inspector when switching rooms or opening Settings", () => {
    expect(roomChangeStaysOnTrack("collection", selected as never, "/a")).toBeNull()
    expect(roomChangeStaysOnTrack("settings", selected as never, "/a")).toBeNull()
    expect(roomChangeStaysOnTrack("inbox", null, "/a")).toBeNull()
  })
})
