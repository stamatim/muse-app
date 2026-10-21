import { describe, expect, test } from "bun:test"

import {
  buildPaletteCommands,
  clampIndex,
  filterCommands,
  groupCommands,
  interpretPaletteKey,
  matchesQuery,
  revealScrollY,
  stepIndex,
  type PaletteCommand,
  type PaletteContext,
} from "./command-palette.ts"

const ctx = (over: Partial<PaletteContext> = {}): PaletteContext => ({
  hasSession: true,
  busy: false,
  inspectorOpen: true,
  playing: false,
  inboxCount: 2,
  selectedCount: 1,
  selectedPlayable: true,
  canQueue: true,
  canProcess: true,
  canDjOn: true,
  canDjOff: false,
  canCold: true,
  ...over,
})

describe("command palette", () => {
  test("filters by every query token across title, group, and keywords", () => {
    const commands = buildPaletteCommands(ctx())
    const rooms = filterCommands(commands, "inbox room")
    expect(rooms.map((item) => item.id)).toEqual(["go-inbox"])
    expect(filterCommands(commands, "rekordbox").map((item) => item.id)).toEqual(["go-dj"])
    expect(filterCommands(commands, "no-such-command")).toEqual([])
    expect(matchesQuery(commands[0]!, "")).toBe(true)
  })

  test("hides disabled commands and groups the rest in a stable order", () => {
    const idle = filterCommands(buildPaletteCommands(ctx({ busy: false, inboxCount: 0 })), "")
    expect(idle.some((item) => item.id === "lib-cancel")).toBe(false)
    expect(idle.some((item) => item.id === "lib-identify")).toBe(false)
    expect(idle.some((item) => item.id === "lib-rebuild")).toBe(true)

    const busy = filterCommands(buildPaletteCommands(ctx({ busy: true })), "")
    expect(busy.some((item) => item.id === "lib-cancel")).toBe(true)
    expect(busy.some((item) => item.id === "lib-rebuild")).toBe(false)

    const grouped = groupCommands(idle)
    expect(grouped.map((entry) => entry.group)).toEqual(["Go", "Library", "Playback", "Track"])
  })

  test("wraps the highlighted index and clamps after the list shrinks", () => {
    expect(stepIndex(0, 3, -1)).toBe(2)
    expect(stepIndex(2, 3, 1)).toBe(0)
    expect(stepIndex(0, 0, 1)).toBe(0)
    expect(clampIndex(8, 3)).toBe(2)
    expect(clampIndex(-2, 3)).toBe(0)
    expect(clampIndex(0, 0)).toBe(0)
  })

  test("palette keys stay local to the overlay", () => {
    expect(interpretPaletteKey("up")).toEqual({ type: "move", delta: -1 })
    expect(interpretPaletteKey("Down")).toEqual({ type: "move", delta: 1 })
    expect(interpretPaletteKey("enter")).toEqual({ type: "run" })
    expect(interpretPaletteKey("escape")).toEqual({ type: "dismiss" })
    expect(interpretPaletteKey("k")).toBeNull()
  })

  test("queue commands sit in Playback and Track", () => {
    const commands = buildPaletteCommands(ctx())
    const ids = commands.map((item) => item.id)
    expect(ids).toContain("queue-next")
    expect(ids).toContain("queue-prev")
    expect(ids).toContain("queue-shuffle")
    expect(ids).toContain("queue-repeat")
    expect(ids).toContain("queue-clear")
    expect(ids).toContain("track-play-next")
    expect(ids).toContain("track-add-queue")
    expect(filterCommands(buildPaletteCommands(ctx({ canQueue: false })), "").some((item) => item.id === "track-play-next")).toBe(
      false,
    )
  })

  test("empty catalog still type-checks as commands", () => {
    const none: PaletteCommand[] = []
    expect(filterCommands(none, "x")).toEqual([])
    expect(groupCommands(none)).toEqual([])
  })
})

describe("palette reveal", () => {
  const view = { top: 100, height: 200 }
  test("visible row does not scroll", () => {
    expect(revealScrollY(0, { top: 120, height: 32 }, view)).toBeNull()
  })
  test("row below the fold scrolls down by the overflow", () => {
    expect(revealScrollY(0, { top: 290, height: 32 }, view)).toBe(-22)
  })
  test("row above the fold scrolls back up, never past the top", () => {
    expect(revealScrollY(-50, { top: 80, height: 32 }, view)).toBe(-30)
    expect(revealScrollY(-10, { top: 60, height: 32 }, view)).toBe(0)
  })
})
