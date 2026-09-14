import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { parse } from "yaml"

import { Downloader } from "./ingest.ts"
import { IdentityEngine } from "./identity.ts"
import { MuseFs, MuseFsLive } from "./fs.ts"
import {
  addField,
  deleteUnplayable,
  identifyInbox,
  identifyPath,
  ingestUrl,
  markProcessed,
  openResolved,
  rebuildIndex,
  saveMetadata,
  setDjLibrary,
} from "./library.ts"
import { FakeDownloaderLive, FakeIdentityLive, resetFakeIdentity, writeUnplayable } from "./test-fakes.ts"
import { writeSineWav } from "./test-wav.ts"

const live = Layer.mergeAll(MuseFsLive, FakeIdentityLive, FakeDownloaderLive)

const run = <A, E>(effect: Effect.Effect<A, E, MuseFs | IdentityEngine | Downloader>) =>
  Effect.runPromise(effect.pipe(Effect.provide(live)))

const vaultTree = () => {
  const root = mkdtempSync(join(tmpdir(), "muse-vault-"))
  const dj = mkdtempSync(join(tmpdir(), "muse-dj-"))
  return { root, dj }
}

afterEach(() => {
  resetFakeIdentity()
})

describe("library spine", () => {
  test("point at a folder, identify, tag, process, toggle DJ, vault stays honest", async () => {
    const { root, dj } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root, djLibraryPath: dj }))
    const { settings, cache } = opened

    expect(existsSync(join(root, "inbox"))).toBe(true)
    expect(existsSync(join(root, "collection"))).toBe(true)
    expect(existsSync(join(root, "cold storage"))).toBe(true)
    expect(existsSync(join(root, ".muse", "schema.yaml"))).toBe(true)

    const dumped = join(root, "inbox", "soundcloud-dump.wav")
    writeSineWav(dumped, { freq: 220 })

    await run(rebuildIndex(settings, cache))
    const identified = await run(identifyInbox(settings, cache))
    expect(identified.identified).toHaveLength(1)

    const inboxTrack = cache.forView("inbox")[0]
    expect(inboxTrack).toBeTruthy()

    const taggedPath = await run(
      saveMetadata(settings, cache, inboxTrack.path, {
        tags: {
          title: "Night Bus",
          artist: "Dusk",
          albumArtist: "Dusk",
          album: "Demos",
          date: "2026",
          trackNumber: "1",
          genres: "minimal, techno",
          remixer: "A Friend",
          label: "Workshop",
          hasCover: false,
        },
        fields: {},
      }),
    )
    expect(taggedPath.endsWith("Dusk - Night Bus.wav")).toBe(true)
    expect(existsSync(taggedPath)).toBe(true)

    const processedPath = await run(markProcessed(settings, cache, taggedPath))
    expect(processedPath.startsWith(join(root, "collection"))).toBe(true)
    expect(existsSync(join(root, "inbox", "Dusk - Night Bus.wav"))).toBe(false)

    const workFiles = readdirSync(join(root, ".muse", "works")).filter((name) => name.endsWith(".yaml"))
    expect(workFiles).toHaveLength(1)
    const work = parse(readFileSync(join(root, ".muse", "works", workFiles[0]!), "utf8")) as {
      processed: boolean
      identity: string
    }
    expect(work.processed).toBe(true)

    const djPath = await run(setDjLibrary(settings, cache, processedPath, true))
    expect(djPath.startsWith(dj)).toBe(true)
    expect(existsSync(join(root, "collection", "Dusk - Night Bus.wav"))).toBe(false)
    expect(existsSync(djPath)).toBe(true)
    expect(cache.forView("collection")).toHaveLength(1)
    expect(cache.forView("dj")).toHaveLength(1)

    const back = await run(setDjLibrary(settings, cache, djPath, false))
    expect(back.startsWith(join(root, "collection"))).toBe(true)
    expect(existsSync(join(dj, "Dusk - Night Bus.wav"))).toBe(false)

    await run(addField(settings, { key: "energy", label: "Energy", kind: "string" }))
    const withField = await run(
      saveMetadata(settings, cache, back, {
        tags: {
          title: "Night Bus",
          artist: "Dusk",
          albumArtist: "Dusk",
          album: "Demos",
          date: "2026",
          trackNumber: "1",
          genres: "minimal, techno",
          remixer: "A Friend",
          label: "Workshop",
          hasCover: false,
        },
        fields: { energy: "7" },
      }),
    )
    const yaml = parse(readFileSync(join(root, ".muse", "works", workFiles[0]!), "utf8")) as {
      fields: { energy: string }
    }
    expect(yaml.fields.energy).toBe("7")
    expect(withField.startsWith(join(root, "collection"))).toBe(true)
    expect(readdirSync(dj).filter((name) => name.endsWith(".wav"))).toHaveLength(0)
    expect(readdirSync(join(root, ".muse", "works"))).not.toContain("Dusk - Night Bus.yaml")
  })

  test("same-format duplicate is rejected; different format loser goes to cold storage", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const { settings, cache } = opened

    const original = join(root, "inbox", "keeper.wav")
    writeSineWav(original, { freq: 110 })
    await run(identifyPath(settings, cache, original))
    await run(
      saveMetadata(settings, cache, cache.forView("inbox")[0]!.path, {
        tags: { title: "Keep", artist: "A", hasCover: true },
        fields: {},
      }),
    )
    const processed = await run(markProcessed(settings, cache, cache.forView("inbox")[0]!.path))

    const sameFormat = join(root, "inbox", "copy.wav")
    writeSineWav(sameFormat, { freq: 110 })
    const rejected = await run(identifyPath(settings, cache, sameFormat))
    expect(rejected.kind).toBe("rejected-same-format")
    expect(existsSync(sameFormat)).toBe(false)
    expect(existsSync(processed)).toBe(true)

    const otherFormat = join(root, "inbox", "copy.m4a")
    writeSineWav(otherFormat, { freq: 110 })
    const demoted = await run(identifyPath(settings, cache, otherFormat))
    expect(demoted.kind).toBe("demoted")
    if (demoted.kind === "demoted") {
      expect(demoted.loser.startsWith(join(root, "cold storage"))).toBe(true)
      expect(existsSync(demoted.loser)).toBe(true)
    }
    expect(cache.forView("cold")).toHaveLength(1)
  })

  test("unplayable files are deleted only when asked", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const { settings, cache } = opened
    const junk = join(root, "inbox", "broken.wav")
    writeUnplayable(junk)
    const result = await run(identifyPath(settings, cache, junk))
    expect(result.kind).toBe("unplayable")
    expect(existsSync(junk)).toBe(true)
    await run(deleteUnplayable(settings, cache, junk))
    expect(existsSync(junk)).toBe(false)
  })

  test("ingest records a download receipt that is not identity", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const { settings, cache } = opened
    const result = await run(ingestUrl(settings, cache, "https://soundcloud.com/dusk/night-bus"))
    expect(result.kind === "identified" || result.kind === "demoted").toBe(true)
    const track = cache.all()[0]
    expect(track?.receipt).toBe("test:night-bus")
    expect(track?.identity).not.toBe(track?.receipt)
  })

  test("sqlite cache rebuilds from the vault", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    writeSineWav(join(root, "inbox", "rebuild-me.wav"), { freq: 99 })
    await run(identifyInbox(opened.settings, opened.cache))
    opened.cache.clear()
    expect(opened.cache.all()).toHaveLength(0)
    await run(rebuildIndex(opened.settings, opened.cache))
    expect(opened.cache.forView("inbox").length).toBe(1)
  })
})
