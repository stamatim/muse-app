import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { MuseFs, MuseFsLive } from "./fs.ts"
import { addSchemaField, ensureMuseSystem, readSchema, readWork, writeWork } from "./muse-system.ts"
import { resolveSettings } from "./rooms.ts"

const run = <A, E>(effect: Effect.Effect<A, E, MuseFs>) =>
  Effect.runPromise(effect.pipe(Effect.provide(MuseFsLive)))

describe(".muse system", () => {
  test("schema starts empty and stores work yaml by identity", async () => {
    const vault = mkdtempSync(join(tmpdir(), "muse-system-"))
    const settings = resolveSettings({ vaultPath: vault })
    await run(ensureMuseSystem(settings))
    const schema = await run(readSchema(settings))
    expect(schema.fields).toEqual([])

    await run(addSchemaField(settings, { key: "energy", label: "Energy", kind: "string" }))
    const updated = await run(readSchema(settings))
    expect(updated.fields[0]?.key).toBe("energy")

    await run(
      writeWork(settings, {
        identity: "abc123",
        fingerprint: [1, 2, 3],
        processed: true,
        fields: { energy: "8" },
      }),
    )
    const work = await run(readWork(settings, "abc123"))
    expect(work.processed).toBe(true)
    expect(work.fields.energy).toBe("8")
  })
})
