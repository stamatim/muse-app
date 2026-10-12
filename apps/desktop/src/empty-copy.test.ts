import { describe, expect, test } from "bun:test"

import {
  draftDirty,
  folderPickHint,
  inboxRefreshFail,
  inspectorShortcutLabel,
  ingestUrlHint,
  recoverStatus,
  roomEmptyDetail,
  roomEmptyTitle,
  searchEmptyDetail,
  searchEmptyTitle,
  statusAnnounce,
} from "./empty-copy.ts"

describe("empty and error copy", () => {
  test("each room names itself and a next step", () => {
    expect(roomEmptyTitle("inbox")).toBe("Inbox is empty")
    expect(roomEmptyDetail("collection")).toContain("Identify")
    expect(roomEmptyDetail("dj")).toContain("DJ library")
    expect(roomEmptyDetail("cold")).toContain("losers")
  })

  test("search empty names the query and offers an exit", () => {
    expect(searchEmptyTitle("  dusk  ")).toBe("No matches for “dusk”")
    expect(searchEmptyDetail()).toContain("Clear search")
  })

  test("errors that already say what to do are left alone", () => {
    expect(recoverStatus("Vault folder is missing. Choose a folder and try again.")).toBe(
      "Vault folder is missing. Choose a folder and try again.",
    )
    expect(recoverStatus("Permission denied")).toBe(
      "Permission denied Try again, or Rebuild if the list looks stale.",
    )
  })

  test("folder picker and inbox refresh have a recovery line", () => {
    expect(folderPickHint()).toContain("Type the path")
    expect(inboxRefreshFail()).toContain("Identify or Rebuild")
    expect(inspectorShortcutLabel(true)).toContain("⌘I")
  })

  test("draftDirty compares tag maps without caring about missing keys", () => {
    expect(draftDirty({ title: "A" }, { title: "A", artist: "" })).toBe(false)
    expect(draftDirty({ title: "A" }, { title: "B" })).toBe(true)
  })

  test("status announce prefers error, then toast, then job status", () => {
    expect(statusAnnounce("Vault failed. Try again.", "Copied path", "Ready")).toContain("Vault")
    expect(statusAnnounce(null, "Copied path", "Ready")).toBe("Copied path")
    expect(statusAnnounce(null, null, "Ready")).toBe("Ready")
    expect(ingestUrlHint()).toContain("http")
  })
})
