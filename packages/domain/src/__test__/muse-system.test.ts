import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import { MuseFsLive } from "../fs.ts"
import { addSchemaField, ensureMuseSystem, readSchema, readWork, writeWork } from "../muse-system.ts"
import { resolveSettings } from "../rooms.ts"

describe(".muse system", () => {
  it.effect("schema starts empty and stores work yaml by identity", () =>
    Effect.gen(function* () {
      const vault = mkdtempSync(join(tmpdir(), "muse-system-"))
      const settings = resolveSettings({ vaultPath: vault })
      yield* ensureMuseSystem(settings)
      const schema = yield* readSchema(settings)
      expect(schema.fields).toEqual([])

      yield* addSchemaField(settings, { key: "energy", label: "Energy", kind: "string" })
      const updated = yield* readSchema(settings)
      expect(updated.fields[0]?.key).toBe("energy")

      yield* writeWork(settings, {
        identity: "abc123",
        fingerprint: [1, 2, 3],
        processed: true,
        fields: { energy: "8" },
      })
      const work = yield* readWork(settings, "abc123")
      expect(work.processed).toBe(true)
      expect(work.fields.energy).toBe("8")
    }).pipe(Effect.provide(MuseFsLive)),
  )
})
