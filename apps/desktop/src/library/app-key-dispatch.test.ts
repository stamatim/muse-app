import { describe, expect, test } from "bun:test"

import { interpretKey } from "../app-keys.ts"
import { nextDismiss, resolveAppCommand, type OverlayState } from "./app-key-dispatch.ts"

const idle: OverlayState = {
  paletteOpen: false,
  nowPlayingOpen: false,
  menu: null,
  sortOpen: false,
  dirtyAsk: null,
  trashAsk: null,
  toastCount: 0,
}

describe("overlay dismiss stack", () => {
  test("Escape closes the top overlay in the same order as the window handler", () => {
    expect(nextDismiss({ ...idle, paletteOpen: true, menu: { path: "a" } })).toBe("palette")
    expect(nextDismiss({ ...idle, nowPlayingOpen: true, sortOpen: true })).toBe("now-playing")
    expect(nextDismiss({ ...idle, menu: { path: "a" }, sortOpen: true })).toBe("menu")
    expect(nextDismiss({ ...idle, sortOpen: true, dirtyAsk: {} })).toBe("sort")
    expect(nextDismiss({ ...idle, dirtyAsk: {}, trashAsk: {} })).toBe("dirty")
    expect(nextDismiss({ ...idle, trashAsk: {}, toastCount: 2 })).toBe("trash")
    expect(nextDismiss({ ...idle, toastCount: 1 })).toBe("toast")
    expect(nextDismiss(idle)).toBeNull()
  })
})

describe("resolveAppCommand", () => {
  const key = (name: string, mods?: { cmd?: boolean; shift?: boolean }) =>
    interpretKey(name, mods, { typing: false, chrome: false })!

  test("⌘K and ⌘I always win, even over an open menu", () => {
    expect(resolveAppCommand(key("k", { cmd: true }), { ...idle, menu: {} }, "k")).toEqual({
      type: "toggle-palette",
    })
    expect(resolveAppCommand(key("i", { cmd: true }), { ...idle, sortOpen: true }, "i")).toEqual({
      type: "toggle-inspector",
    })
  })

  test("open palette swallows playback and list keys", () => {
    expect(resolveAppCommand(key(" "), { ...idle, paletteOpen: true }, " ")).toEqual({ type: "ignore" })
    expect(resolveAppCommand(key("down"), { ...idle, paletteOpen: true }, "down")).toEqual({
      type: "ignore",
    })
  })

  test("open menu keeps Space as play/pause and owns arrows", () => {
    expect(resolveAppCommand(key(" "), { ...idle, menu: {} }, " ")).toEqual({ type: "play-pause" })
    expect(resolveAppCommand(key("down"), { ...idle, menu: {} }, "down")).toEqual({ type: "ignore" })
    expect(resolveAppCommand(key("enter"), { ...idle, sortOpen: true }, "enter")).toEqual({
      type: "ignore",
    })
  })

  test("list and transport keys pass through when no overlay owns them", () => {
    expect(resolveAppCommand(key(" "), idle, " ")).toEqual({ type: "play-pause" })
    expect(resolveAppCommand(key("enter"), idle, "enter")).toEqual({ type: "play-selected" })
    expect(resolveAppCommand(key("m"), idle, "m")).toEqual({ type: "toggle-mute" })
    expect(resolveAppCommand(key("left"), idle, "left")).toEqual({ type: "seek", delta: -10 })
    expect(resolveAppCommand(key("down", { shift: true }), idle, "down")).toEqual({
      type: "move",
      delta: 1,
      extend: true,
    })
    expect(resolveAppCommand(key("a", { cmd: true }), idle, "a")).toEqual({ type: "select-all" })
  })
})
