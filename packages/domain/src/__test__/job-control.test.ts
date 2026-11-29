import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import { checkAbort, formatCancelled, isJobCancelled, JobCancelled } from "../job-control.ts"

describe("job cancel", () => {
  it.effect("checkAbort fails only after abort", () =>
    Effect.gen(function* () {
      const signal = new AbortController()
      yield* checkAbort(signal.signal, "Identify")
      signal.abort()
      const failed = yield* checkAbort(signal.signal, "Identify").pipe(Effect.flip)
      expect(failed).toBeInstanceOf(JobCancelled)
      expect(failed.job).toBe("Identify")
      expect(isJobCancelled(failed)).toBe(true)
      expect(formatCancelled("Identify", 2, 5)).toBe("Identify cancelled · 2/5")
    }),
  )
})
