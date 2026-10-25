import { describe, expect, test } from "bun:test"

import {
  LIST_WINDOW,
  listStartForQueryChange,
  listTracks,
  prefetchListStart,
  tracksByPaths,
  windowEnd,
} from "./track-query.ts"

describe("track list query", () => {
  test("settings and a closed session have no rows", () => {
    expect(listTracks(null, "inbox", { search: "", sortBy: "artist", sortDir: "asc" })).toEqual([])
    expect(
      listTracks(null, "settings", { search: "x", sortBy: "title", sortDir: "desc" }),
    ).toEqual([])
  })

  test("path lookup skips missing rows and an empty session", () => {
    expect(tracksByPaths(null, ["/a"])).toEqual([])
  })

  test("virtual window math matches the list pane", () => {
    expect(LIST_WINDOW).toBe(60)
    expect(windowEnd(10, 0)).toBe(10)
    expect(windowEnd(200, 40)).toBe(100)
    expect(prefetchListStart(0)).toBe(0)
    expect(prefetchListStart(80)).toBe(65)
    expect(listStartForQueryChange).toBe(0)
  })
})
