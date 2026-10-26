import { describe, expect, test } from "bun:test"

import {
  PLAYER_CONTROL,
  PLAYER_COVER,
  PLAYER_HEIGHT,
  PLAYER_PLAY,
  PLAYER_SEEK_HIT,
  PLAYER_SIDE_LEFT,
  PLAYER_SIDE_RIGHT,
  controlBox,
  elapsedLabel,
  playButtonPaint,
  playButtonState,
  remainingLabel,
  remainingSecs,
  shownPosition,
} from "./player-chrome.ts"

describe("player chrome contract", () => {
  test("play is 40px and every other hit is at least 32px", () => {
    expect(PLAYER_PLAY).toBe(40)
    expect(PLAYER_CONTROL).toBe(32)
    expect(PLAYER_COVER).toBe(40)
    expect(PLAYER_SEEK_HIT).toBeGreaterThanOrEqual(32)
    expect(PLAYER_HEIGHT).toBeGreaterThanOrEqual(PLAYER_PLAY + PLAYER_SEEK_HIT - 8)
    expect(controlBox("play")).toBe(40)
    expect(controlBox("control")).toBe(32)
    expect(PLAYER_SIDE_LEFT).toBeGreaterThan(180)
    expect(PLAYER_SIDE_RIGHT).toBeGreaterThan(180)
  })

  test("play is idle or disabled with no track, never a filled primary square", () => {
    expect(playButtonState(false, false, false)).toBe("disabled")
    expect(playButtonState(false, false, true)).toBe("idle")
    expect(playButtonState(true, false, true)).toBe("ready")
    expect(playButtonState(true, true, true)).toBe("playing")
    expect(playButtonPaint("idle")).toEqual({
      fill: "none",
      icon: "play",
      radius: "full",
      size: 40,
      disabled: false,
      label: "Play",
    })
    expect(playButtonPaint("disabled").fill).toBe("none")
    expect(playButtonPaint("disabled").disabled).toBe(true)
    expect(playButtonPaint("ready")).toMatchObject({ fill: "primary", icon: "play", radius: "full", size: 40 })
    expect(playButtonPaint("playing")).toMatchObject({ fill: "primary", icon: "pause", label: "Pause" })
  })

  test("player bar keeps play on the 40px circular token, not IconButton lg", async () => {
    const src = await Bun.file(new URL("./player-bar.tsx", import.meta.url)).text()
    expect(src).toContain("PlayButton")
    expect(src).toContain("radius.full")
    expect(src).toContain("PLAYER_PLAY")
    expect(src).toContain("playButtonState")
    expect(src).not.toMatch(/name=\{snap\.playing \? "pause" : "play"\}/)
  })

  test("elapsed and remaining follow the drag ratio, then playback", () => {
    expect(shownPosition(10, 100, null)).toBe(10)
    expect(shownPosition(10, 100, 0.4)).toBe(40)
    expect(remainingSecs(10, 100, null)).toBe(90)
    expect(remainingSecs(10, 100, 0.4)).toBe(60)
    expect(elapsedLabel(65, 80, null)).toBe("1:05")
    expect(remainingLabel(65, 80, null)).toBe("-0:15")
    expect(remainingLabel(0, 0, null)).toBe("-0:00")
    expect(remainingLabel(0, 200, 1)).toBe("-0:00")
  })
})
