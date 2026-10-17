import { describe, expect, test } from "bun:test"

import { isActivateKey, nowPlayingAnnounce, seekValueText, trackRowLabel, volumeValueText } from "./a11y.ts"

describe("accesskit helpers", () => {
  test("activate keys include enter and space", () => {
    expect(isActivateKey("Enter")).toBe(true)
    expect(isActivateKey(" ")).toBe(true)
    expect(isActivateKey("space")).toBe(true)
    expect(isActivateKey("escape")).toBe(false)
  })

  test("announcements keep role copy honest", () => {
    expect(nowPlayingAnnounce("Track", "Artist", true, true)).toBe("Now playing Track, Artist")
    expect(nowPlayingAnnounce("Track", null, false, true)).toBe("Paused Track")
    expect(nowPlayingAnnounce("Track", null, true, false)).toBe("Nothing playing")
    expect(volumeValueText(0.42)).toBe("42 percent")
    expect(seekValueText("1:02", "3:00")).toBe("1:02 of 3:00")
    expect(trackRowLabel("Song", "Someone", "3:12", false)).toBe("Song, Someone, 3:12, Unplayable")
  })
})
