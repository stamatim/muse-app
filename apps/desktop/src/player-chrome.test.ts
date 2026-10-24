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
