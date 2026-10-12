import { describe, expect, test } from "bun:test"

import { actionLabel, nextActionPhase, shouldClearFeedback } from "./action-state.ts"

describe("action state machine", () => {
  test("walks idle → processing → success/error and ignores stray finishes", () => {
    expect(nextActionPhase("idle", "start")).toBe("processing")
    expect(nextActionPhase("processing", "succeed")).toBe("success")
    expect(nextActionPhase("processing", "fail")).toBe("error")
    expect(nextActionPhase("processing", "cancel")).toBe("idle")
    expect(nextActionPhase("idle", "succeed")).toBe("idle")
    expect(nextActionPhase("success", "fail")).toBe("success")
    expect(nextActionPhase("error", "clear")).toBe("idle")
  })

  test("holds success and error briefly, then clears", () => {
    expect(shouldClearFeedback("success", 1499)).toBe(false)
    expect(shouldClearFeedback("success", 1500)).toBe(true)
    expect(shouldClearFeedback("error", 2000, 1800)).toBe(true)
    expect(shouldClearFeedback("processing", 5000)).toBe(false)
    expect(shouldClearFeedback("idle", 5000)).toBe(false)
  })

  test("labels the Download button from the phase", () => {
    expect(actionLabel("idle")).toBe("Download")
    expect(actionLabel("processing")).toBe("Downloading")
    expect(actionLabel("success")).toBe("Downloaded")
    expect(actionLabel("error")).toBe("Failed")
  })
})
