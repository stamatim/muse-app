import { describe, expect, test } from "bun:test"

import {
  defaultDuration,
  dismissToast,
  dismissTopToast,
  expireToasts,
  pauseToasts,
  pushToast,
  resumeToasts,
  statusFromToasts,
  TOAST_MAX,
  TOAST_SUCCESS_MS,
} from "./toast-queue.ts"

describe("toast queue", () => {
  test("success auto-dismisses; error and undo stay", () => {
    expect(defaultDuration("success", false)).toBe(TOAST_SUCCESS_MS)
    expect(defaultDuration("error", false)).toBeNull()
    expect(defaultDuration("success", true)).toBeNull()
  })

  test("push stacks newest last and caps the queue", () => {
    let queue = pushToast([], { title: "One" }, 1)
    queue = pushToast(queue, { title: "Two" }, 2)
    queue = pushToast(queue, { title: "Three" }, 3)
    queue = pushToast(queue, { title: "Four" }, 4)
    expect(queue).toHaveLength(TOAST_MAX)
    expect(queue.map((item) => item.title)).toEqual(["Two", "Three", "Four"])
  })

  test("hover pause holds the remaining time, then expire drops due items", () => {
    const started = pushToast([], { kind: "success", title: "Saved", durationMs: 1000 }, 0)
    const paused = pauseToasts(started, 400)
    expect(paused[0]?.paused).toBe(true)
    expect(paused[0]?.remainingMs).toBe(600)
    expect(expireToasts(paused, 2000)).toHaveLength(1)
    const resumed = resumeToasts(paused, 2000)
    expect(resumed[0]?.paused).toBe(false)
    expect(expireToasts(resumed, 2599)).toHaveLength(1)
    expect(expireToasts(resumed, 2601)).toHaveLength(0)
  })

  test("dismiss by id or from the top; status reads the newest", () => {
    let queue = pushToast([], { title: "A" }, 1)
    queue = pushToast(queue, { title: "B", detail: "ok" }, 2)
    expect(statusFromToasts(queue)).toBe("B · ok")
    queue = dismissTopToast(queue)
    expect(queue.map((item) => item.title)).toEqual(["A"])
    queue = dismissToast(queue, queue[0]!.id)
    expect(queue).toEqual([])
    expect(dismissTopToast([])).toEqual([])
  })
})
