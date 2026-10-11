import { existsSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { parse, stringify } from "yaml"

import { Downloader } from "./ingest.ts"
import { IdentityEngine } from "./identity.ts"
import { MuseFs, MuseFsLive } from "./fs.ts"
import { identifyInbox, identifyPath, openResolved, rebuildIndex, syncIndex } from "./library.ts"
import { probeCallCount, FakeDownloaderLive, FakeIdentityLive, resetFakeIdentity } from "./test-fakes.ts"
import { writeSineWav } from "./test-wav.ts"

const live = Layer.mergeAll(MuseFsLive, FakeIdentityLive, FakeDownloaderLive)

const run = <A, E>(effect: Effect.Effect<A, E, MuseFs | IdentityEngine | Downloader>) =>
  Effect.runPromise(effect.pipe(Effect.provide(live)))

afterEach(() => {
  resetFakeIdentity()
})

describe("incremental vault open", () => {
  test("reopening a vault reuses the cache and does not re-decode unchanged files", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    writeSineWav(join(root, "inbox", "one.wav"), { freq: 220 })
    writeSineWav(join(root, "inbox", "two.wav"), { freq: 330 })
    await run(identifyInbox(opened.settings, opened.cache))
    const afterIdentify = probeCallCount()
    expect(afterIdentify).toBeGreaterThan(0)
    expect(opened.cache.forView("inbox")).toHaveLength(2)

    resetFakeIdentity()
    const again = await run(syncIndex(opened.settings, opened.cache))
    expect(again.mode).toBe("incremental")
    expect(again.probed).toBe(0)
    expect(again.unchanged).toBe(2)
    expect(again.added).toBe(0)
    expect(again.updated).toBe(0)
    expect(again.removed).toBe(0)
    expect(probeCallCount()).toBe(0)
    expect(opened.cache.forView("inbox")).toHaveLength(2)
  })

  test("only new, changed, and removed files are processed", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    const stable = join(root, "inbox", "stable.wav")
    const changing = join(root, "inbox", "changing.wav")
    const leaving = join(root, "inbox", "leaving.wav")
    writeSineWav(stable, { freq: 100 })
    writeSineWav(changing, { freq: 200 })
    writeSineWav(leaving, { freq: 300 })
    await run(syncIndex(opened.settings, opened.cache))
    expect(opened.cache.all()).toHaveLength(3)
    resetFakeIdentity()

    unlinkSync(leaving)
    writeSineWav(changing, { freq: 201 })
    const added = join(root, "inbox", "fresh.wav")
    writeSineWav(added, { freq: 400 })

    const report = await run(syncIndex(opened.settings, opened.cache))
    expect(report.removed).toBe(1)
    expect(report.added).toBe(1)
    expect(report.updated).toBe(1)
    expect(report.unchanged).toBe(1)
    expect(report.probed).toBe(2)
    expect(probeCallCount()).toBe(2)
    expect(opened.cache.byPath(leaving)).toBeUndefined()
    expect(opened.cache.byPath(added)).toBeTruthy()
    expect(opened.cache.byPath(stable)).toBeTruthy()
    expect(opened.cache.all()).toHaveLength(3)
  })

  test("mtime-only changes are re-decoded", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    const path = join(root, "inbox", "touched.wav")
    writeSineWav(path, { freq: 180 })
    await run(syncIndex(opened.settings, opened.cache))
    resetFakeIdentity()

    const later = new Date(Date.now() + 5_000)
    utimesSync(path, later, later)
    const report = await run(syncIndex(opened.settings, opened.cache))
    expect(report.updated).toBe(1)
    expect(report.probed).toBe(1)
    expect(report.unchanged).toBe(0)
    expect(probeCallCount()).toBe(1)
  })

  test("YAML-only work edits are picked up without decoding", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    const path = join(root, "inbox", "yaml.wav")
    writeSineWav(path, { freq: 160 })
    await run(identifyPath(opened.settings, opened.cache, path))
    const track = opened.cache.byPath(path)!
    expect(track.processed).toBe(false)
    resetFakeIdentity()

    const yamlPath = join(root, ".muse", "works", `${track.identity}.yaml`)
    expect(existsSync(yamlPath)).toBe(true)
    const current = parse(readFileSync(yamlPath, "utf8")) as {
      identity: string
      fingerprint: number[]
      processed: boolean
      fields: Record<string, string>
    }
    writeFileSync(
      yamlPath,
      stringify({ ...current, processed: true, fields: { energy: "8" } }),
    )

    const report = await run(syncIndex(opened.settings, opened.cache))
    expect(report.probed).toBe(0)
    expect(report.unchanged).toBe(1)
    expect(probeCallCount()).toBe(0)
    const refreshed = opened.cache.byPath(path)!
    expect(refreshed.processed).toBe(true)
    expect(refreshed.fields.energy).toBe("8")
  })

  test("explicit rebuild re-decodes every file", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    writeSineWav(join(root, "inbox", "a.wav"), { freq: 90 })
    writeSineWav(join(root, "inbox", "b.wav"), { freq: 91 })
    await run(syncIndex(opened.settings, opened.cache))
    resetFakeIdentity()

    const rebuilt = await run(rebuildIndex(opened.settings, opened.cache))
    expect(rebuilt).toHaveLength(2)
    expect(probeCallCount()).toBe(2)
    expect(opened.cache.forView("inbox")).toHaveLength(2)
  })
})
