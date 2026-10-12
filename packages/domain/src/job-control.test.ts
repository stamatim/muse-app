import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { checkAbort, formatCancelled, isJobCancelled, JobCancelled } from "./job-control.ts"

describe("job cancel", () => {
  test("checkAbort fails only after abort", async () => {
    const signal = new AbortController()
    await Effect.runPromise(checkAbort(signal.signal, "Identify"))
    signal.abort()
    const failed = await Effect.runPromise(checkAbort(signal.signal, "Identify").pipe(Effect.flip))
    expect(failed).toBeInstanceOf(JobCancelled)
    expect(failed.job).toBe("Identify")
    expect(isJobCancelled(failed)).toBe(true)
    expect(formatCancelled("Identify", 2, 5)).toBe("Identify cancelled · 2/5")
  })
})
