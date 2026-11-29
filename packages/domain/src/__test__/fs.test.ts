import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import { FileIoFailed } from "../errors.ts"
import { makeNodeFs } from "../fs.ts"

describe("muse fs errors", () => {
  it.effect("filesystem failures are typed errors, not defects", () =>
    Effect.gen(function* () {
      const fs = makeNodeFs()
      const missing = join(mkdtempSync(join(tmpdir(), "muse-fs-")), "nope.txt")
      const result = yield* fs.readText(missing).pipe(Effect.result)
      expect(result._tag).toBe("Failure")
      if (result._tag === "Failure") {
        expect(result.failure).toBeInstanceOf(FileIoFailed)
        expect(result.failure.op).toBe("read")
      }
    }),
  )
})
