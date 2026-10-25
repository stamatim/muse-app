import { describe, expect, test } from "bun:test"

import { interpretKey, SEEK_STEP_SECS, seekTarget } from "./app-keys.ts"

describe("app keys", () => {
  test("space and enter play only when a field is not focused", () => {
    expect(interpretKey("space", {}, false)).toEqual({ type: "play-pause" })
    expect(interpretKey("enter", {}, false)).toEqual({ type: "play-selected" })
    expect(interpretKey(" ", {}, true)).toBeNull()
    expect(interpretKey("enter", {}, true)).toBeNull()
  })

  test("m toggles mute when a field is not focused", () => {
    expect(interpretKey("m", {}, false)).toEqual({ type: "toggle-mute" })
    expect(interpretKey("m", {}, true)).toBeNull()
    expect(interpretKey("m", {}, { typing: false, chrome: true })).toBeNull()
  })

  test("arrows seek 10 seconds, matching the player skip labels", () => {
    expect(SEEK_STEP_SECS).toBe(10)
    expect(interpretKey("left", {}, false)).toEqual({ type: "seek", delta: -10 })
    expect(interpretKey("right", {}, false)).toEqual({ type: "seek", delta: 10 })
    expect(interpretKey("left", {}, true)).toBeNull()
  })

  test("up and down move the list; shift extends", () => {
    expect(interpretKey("up", {}, false)).toEqual({ type: "move", delta: -1, extend: false })
    expect(interpretKey("down", { shift: true }, false)).toEqual({ type: "move", delta: 1, extend: true })
    expect(interpretKey("home", { shift: true }, false)).toEqual({
      type: "move-edge",
      edge: "start",
      extend: true,
    })
  })

  test("inspector, palette, escape, and select-all still work while typing", () => {
    expect(interpretKey("i", { cmd: true }, true)).toEqual({ type: "toggle-inspector" })
    expect(interpretKey("k", { cmd: true }, true)).toEqual({ type: "command-palette" })
    expect(interpretKey("k", { ctrl: true }, false)).toEqual({ type: "command-palette" })
    expect(interpretKey("left", { cmd: true }, true)).toEqual({ type: "queue-prev" })
    expect(interpretKey("right", { ctrl: true }, { typing: false, chrome: true })).toEqual({ type: "queue-next" })
    expect(interpretKey("escape", {}, true)).toEqual({ type: "dismiss" })
    expect(interpretKey("a", { ctrl: true }, false)).toEqual({ type: "select-all" })
    expect(interpretKey("a", { ctrl: true }, true)).toBeNull()
  })

  test("focused chrome leaves Space and arrows to the control", () => {
    expect(interpretKey("space", {}, { typing: false, chrome: true })).toBeNull()
    expect(interpretKey("left", {}, { typing: false, chrome: true })).toBeNull()
    expect(interpretKey("enter", {}, { typing: false, chrome: true })).toBeNull()
    expect(interpretKey("space", {}, { typing: false, chrome: false })).toEqual({ type: "play-pause" })
  })

  test("seekTarget clamps to the loaded duration", () => {
    expect(seekTarget(4, 20, 10)).toBe(14)
    expect(seekTarget(4, 20, -10)).toBe(0)
    expect(seekTarget(18, 20, 10)).toBe(20)
    expect(seekTarget(5, 0, 10)).toBe(0)
  })
})
