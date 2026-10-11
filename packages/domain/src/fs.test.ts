import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { FileIoFailed } from "./errors.ts"
import { makeNodeFs } from "./fs.ts"

describe("muse fs errors", () => {
  test("filesystem failures are typed errors, not defects", async () => {
    const fs = makeNodeFs()
    const missing = join(mkdtempSync(join(tmpdir(), "muse-fs-")), "nope.txt")
    const result = await Effect.runPromise(fs.readText(missing).pipe(Effect.either))
    expect(result._tag).toBe("Left")
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(FileIoFailed)
      expect(result.left.op).toBe("read")
    }
  })
})
