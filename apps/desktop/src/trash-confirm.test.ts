import { describe, expect, test } from "bun:test"

import { decideTrash, requestTrashConfirm } from "./trash-confirm.ts"

describe("trash confirmation", () => {
  test("asking does not confirm, and cancel leaves the file decision unconfirmed", () => {
    const pending = requestTrashConfirm("/vault/inbox/broken.wav")
    expect(pending.path).toBe("/vault/inbox/broken.wav")
    expect(decideTrash(pending, "cancel")).toEqual({
      confirmed: false,
      path: "/vault/inbox/broken.wav",
      paths: ["/vault/inbox/broken.wav"],
    })
    expect(decideTrash(null, "confirm")).toEqual({ confirmed: false, path: null, paths: [] })
    expect(decideTrash(null, "cancel")).toEqual({ confirmed: false, path: null, paths: [] })
  })

  test("only an explicit confirm sends the file", () => {
    const pending = requestTrashConfirm("/vault/inbox/broken.wav")
    expect(decideTrash(pending, "confirm")).toEqual({
      confirmed: true,
      path: "/vault/inbox/broken.wav",
      paths: ["/vault/inbox/broken.wav"],
    })
  })
})
