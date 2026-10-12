import { describe, expect, test } from "bun:test"

import {
  decideDirty,
  dirtyConfirmTitle,
  inspectorDraftDirty,
  leavingDirtyTrack,
  requestDirtyConfirm,
} from "./dirty-guard.ts"

describe("dirty-tag guard", () => {
  test("only warns when leaving a dirty track for another path", () => {
    expect(leavingDirtyTrack(true, "/a", "/b")).toBe(true)
    expect(leavingDirtyTrack(true, "/a", "/a")).toBe(false)
    expect(leavingDirtyTrack(false, "/a", "/b")).toBe(false)
    expect(leavingDirtyTrack(true, null, "/b")).toBe(false)
  })

  test("save and discard proceed; stay and a missing prompt do not", () => {
    const pending = requestDirtyConfirm("/a", "Night Bus")
    expect(dirtyConfirmTitle(pending.title)).toBe("Save tags for “Night Bus”?")
    expect(decideDirty(pending, "save")).toBe(true)
    expect(decideDirty(pending, "discard")).toBe(true)
    expect(decideDirty(pending, "stay")).toBe(false)
    expect(decideDirty(null, "save")).toBe(false)
  })

  test("inspector draft is dirty when tags, fields, or a cover path change", () => {
    const selected = {
      title: "A",
      fields: { energy: "1" },
    }
    expect(inspectorDraftDirty(selected, { title: "A" }, { energy: "1" }, "")).toBe(false)
    expect(inspectorDraftDirty(selected, { title: "B" }, { energy: "1" }, "")).toBe(true)
    expect(inspectorDraftDirty(selected, { title: "A" }, { energy: "2" }, "")).toBe(true)
    expect(inspectorDraftDirty(selected, { title: "A" }, { energy: "1" }, "/art.jpg")).toBe(true)
  })
})
