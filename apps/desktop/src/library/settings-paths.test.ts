import { describe, expect, test } from "bun:test"

import {
  canIngestUrl,
  canOpenVault,
  canSaveNewField,
  isFieldKeyReady,
  isVaultPathReady,
  normalizePickedFolder,
  pathDraftValue,
} from "./settings-paths.ts"

describe("settings path helpers", () => {
  test("strips a trailing slash from a picked folder and ignores cancel", () => {
    expect(normalizePickedFolder("/Users/you/Music/Muse/")).toBe("/Users/you/Music/Muse")
    expect(normalizePickedFolder("/Users/you/Music/Muse")).toBe("/Users/you/Music/Muse")
    expect(normalizePickedFolder(null)).toBeNull()
    expect(normalizePickedFolder("")).toBeNull()
  })

  test("Open vault stays disabled until a trimmed path exists", () => {
    expect(isVaultPathReady(undefined)).toBe(false)
    expect(isVaultPathReady("   ")).toBe(false)
    expect(isVaultPathReady("/vault")).toBe(true)
    expect(canOpenVault("/vault", true)).toBe(false)
    expect(canOpenVault("/vault", false)).toBe(true)
    expect(canOpenVault("  ", false)).toBe(false)
  })

  test("Add field stays disabled until a trimmed key exists", () => {
    expect(isFieldKeyReady("")).toBe(false)
    expect(isFieldKeyReady("  bpm  ")).toBe(true)
    expect(canSaveNewField("bpm", true)).toBe(false)
    expect(canSaveNewField("bpm", false)).toBe(true)
  })

  test("Download stays disabled until a live http(s) URL and an idle job", () => {
    expect(canIngestUrl("https://soundcloud.com/a", false, "idle")).toBe(true)
    expect(canIngestUrl("http://example.com/a", false, "idle")).toBe(true)
    expect(canIngestUrl("https://soundcloud.com/a", true, "idle")).toBe(false)
    expect(canIngestUrl("https://soundcloud.com/a", false, "processing")).toBe(false)
    expect(canIngestUrl("soundcloud.com/a", false, "idle")).toBe(false)
    expect(canIngestUrl("  ", false, "idle")).toBe(false)
  })

  test("path drafts prefer the typed value and fall back to the session path", () => {
    expect(pathDraftValue("/typed", "/session")).toBe("/typed")
    expect(pathDraftValue(undefined, "/session")).toBe("/session")
    expect(pathDraftValue(undefined, undefined)).toBe("")
  })
})
