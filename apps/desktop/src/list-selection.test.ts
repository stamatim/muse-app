import { describe, expect, test } from "bun:test"

import {
  clickModsFromEvent,
  clickSelect,
  emptySelection,
  isSelected,
  moveSelect,
  moveToEdge,
  pruneSelection,
  revealIndex,
  selectAll,
} from "./list-selection.ts"

const paths = ["/a", "/b", "/c", "/d"]

describe("list selection", () => {
  test("plain click replaces the selection", () => {
    const next = clickSelect(paths, emptySelection(), "/b", { toggle: false, range: false })
    expect(next).toEqual({ anchor: "/b", focus: "/b", paths: ["/b"] })
  })

  test("cmd/ctrl click toggles membership and moves the anchor", () => {
    const one = clickSelect(paths, emptySelection(), "/a", { toggle: false, range: false })
    const two = clickSelect(paths, one, "/c", { toggle: true, range: false })
    expect(two.paths).toEqual(["/a", "/c"])
    const off = clickSelect(paths, two, "/a", { toggle: true, range: false })
    expect(off.paths).toEqual(["/c"])
    expect(off.anchor).toBe("/c")
    expect(off.focus).toBe("/c")
    expect(clickSelect(paths, off, "/c", { toggle: true, range: false })).toEqual(emptySelection())
  })

  test("shift click selects the inclusive range from the anchor", () => {
    const start = clickSelect(paths, emptySelection(), "/b", { toggle: false, range: false })
    const range = clickSelect(paths, start, "/d", { toggle: false, range: true })
    expect(range).toEqual({ anchor: "/b", focus: "/d", paths: ["/b", "/c", "/d"] })
  })

  test("arrows move focus and optionally extend from the anchor", () => {
    const start = clickSelect(paths, emptySelection(), "/b", { toggle: false, range: false })
    expect(moveSelect(paths, start, 1, false).paths).toEqual(["/c"])
    expect(moveSelect(paths, start, -1, true).paths).toEqual(["/a", "/b"])
    expect(moveSelect(paths, start, 10, false).focus).toBe("/d")
    expect(moveSelect([], start, 1, false)).toEqual(emptySelection())
  })

  test("home and end jump the list, with shift extending", () => {
    const start = clickSelect(paths, emptySelection(), "/c", { toggle: false, range: false })
    expect(moveToEdge(paths, start, "start", false).focus).toBe("/a")
    expect(moveToEdge(paths, start, "end", true).paths).toEqual(["/c", "/d"])
  })

  test("select all keeps a live anchor", () => {
    const start = clickSelect(paths, emptySelection(), "/b", { toggle: false, range: false })
    const all = selectAll(paths, start)
    expect(all.paths).toEqual(paths)
    expect(all.anchor).toBe("/b")
  })

  test("prune drops paths that left the visible list", () => {
    const current = { anchor: "/gone", focus: "/gone", paths: ["/gone", "/b"] }
    expect(pruneSelection(["/b", "/c"], current)).toEqual({
      anchor: "/b",
      focus: "/b",
      paths: ["/b"],
    })
    expect(pruneSelection(["/c"], current)).toEqual(emptySelection())
  })

  test("revealIndex keeps the focused row inside the virtual window", () => {
    expect(revealIndex(2, 0, 4)).toBe(0)
    expect(revealIndex(0, 2, 4)).toBe(0)
    expect(revealIndex(9, 0, 4)).toBe(6)
  })

  test("click mods map cmd/ctrl to toggle and shift to range", () => {
    expect(clickModsFromEvent({ modifiers: { cmd: true } })).toEqual({ toggle: true, range: false })
    expect(clickModsFromEvent({ modifiers: { ctrl: true, shift: true } })).toEqual({
      toggle: true,
      range: true,
    })
  })

  test("isSelected is membership, not just the anchor", () => {
    const sel = { anchor: "/a", focus: "/c", paths: ["/a", "/b", "/c"] }
    expect(isSelected(sel, "/b")).toBe(true)
    expect(isSelected(sel, "/d")).toBe(false)
  })
})
