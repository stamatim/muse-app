import { expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { VaultWatcher } from "../ports.ts"
import { VaultWatcherLive } from "../watcher-live.ts"

it.live("reports real changes under the root, and stops when its scope closes", () =>
  Effect.gen(function* () {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "muse-watch-")))
    yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(root, { recursive: true, force: true })))
    mkdirSync(join(root, "Downtify"))
    const seen = new Set<string>()
    const sees = (path: string) =>
      Effect.gen(function* () {
        while (!seen.has(path.normalize("NFC"))) yield* Effect.sleep("10 millis")
      }).pipe(Effect.timeout("5 seconds"))

    yield* Effect.gen(function* () {
      const watcher = yield* VaultWatcher
      const changes = yield* watcher.watch(root)
      yield* Stream.runForEach(changes, (path) => Effect.sync(() => void seen.add(path.normalize("NFC")))).pipe(
        Effect.forkScoped,
      )
      yield* Effect.sleep("200 millis")
      writeFileSync(join(root, "Downtify", "Beyoncé.wav"), "x")
      yield* sees(join(root, "Downtify", "Beyoncé.wav"))
      renameSync(join(root, "Downtify", "Beyoncé.wav"), join(root, "Downtify", "renamed.wav"))
      yield* sees(join(root, "Downtify", "renamed.wav"))
    }).pipe(Effect.scoped)

    writeFileSync(join(root, "Downtify", "after.wav"), "x")
    yield* Effect.sleep("300 millis")
    expect(seen.has(join(root, "Downtify", "after.wav"))).toBe(false)
  }).pipe(Effect.scoped, Effect.provide(VaultWatcherLive)),
)
