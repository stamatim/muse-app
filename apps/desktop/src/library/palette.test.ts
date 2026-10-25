import { describe, expect, test } from "bun:test"

import { paletteRoom, paletteTrackAction } from "./palette.ts"

describe("command palette maps", () => {
  test("Go commands resolve to rooms including Settings", () => {
    expect(paletteRoom("go-inbox")).toBe("inbox")
    expect(paletteRoom("go-collection")).toBe("collection")
    expect(paletteRoom("go-dj")).toBe("dj")
    expect(paletteRoom("go-cold")).toBe("cold")
    expect(paletteRoom("go-settings")).toBe("settings")
    expect(paletteRoom("lib-rebuild")).toBeUndefined()
  })

  test("Track commands map onto the same action ids as the row menu", () => {
    expect(paletteTrackAction("track-play")).toBe("play")
    expect(paletteTrackAction("track-play-next")).toBe("play-next")
    expect(paletteTrackAction("track-add-queue")).toBe("add-queue")
    expect(paletteTrackAction("track-trash")).toBe("trash")
    expect(paletteTrackAction("lib-identify")).toBeUndefined()
  })
})
