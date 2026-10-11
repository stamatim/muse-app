import { existsSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { parse, stringify } from "yaml"

import { Downloader } from "./ingest.ts"
import { IdentityEngine } from "./identity.ts"
import { MuseFs, MuseFsLive } from "./fs.ts"
import {
  formatIdentifySummary,
  identifyInbox,
  identifyPath,
  markProcessed,
  openResolved,
  rebuildIndex,
  refreshInbox,
  saveMetadata,
  syncIndex,
} from "./library.ts"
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

  test("inbox refresh picks up Finder drops without touching other rooms", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    writeSineWav(join(root, "inbox", "keep-me.wav"), { freq: 77 })
    await run(identifyInbox(opened.settings, opened.cache))
    const tagged = await run(
      saveMetadata(opened.settings, opened.cache, opened.cache.forView("inbox")[0]!.path, {
        tags: { title: "Keep", artist: "A", hasCover: false },
        fields: {},
      }),
    )
    await run(markProcessed(opened.settings, opened.cache, tagged))
    expect(opened.cache.forView("collection")).toHaveLength(1)
    resetFakeIdentity()

    writeSineWav(join(root, "inbox", "finder-drop.wav"), { freq: 88 })
    const report = await run(refreshInbox(opened.settings, opened.cache))
    expect(report.added).toBe(1)
    expect(report.removed).toBe(0)
    expect(opened.cache.forView("inbox")).toHaveLength(1)
    expect(opened.cache.forView("collection")).toHaveLength(1)
    expect(opened.cache.forView("inbox")[0]!.path.endsWith("finder-drop.wav")).toBe(true)
  })

  test("identify reports progress and a durable summary", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-sync-"))
    const opened = await run(openResolved({ vaultPath: root }))
    writeSineWav(join(root, "inbox", "one.wav"), { freq: 50 })
    writeSineWav(join(root, "inbox", "two.wav"), { freq: 51 })
    const ticks: number[] = []
    const report = await run(
      identifyInbox(opened.settings, opened.cache, (progress) => {
        ticks.push(progress.done)
      }),
    )
    expect(ticks.at(-1)).toBe(2)
    expect(report.identified).toHaveLength(2)
    expect(formatIdentifySummary(report, opened.cache.forView("inbox").length)).toBe(
      "Identified 2, 0 duplicates, 2 left",
    )
  })
})
