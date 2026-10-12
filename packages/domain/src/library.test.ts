import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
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
  moveToCold,
  openResolved,
  rebuildIndex,
  restoreFromTrash,
  saveMetadata,
  setDjLibrary,
} from "./library.ts"
import { isInside, roomForPath } from "./rooms.ts"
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
    expect(existsSync(join(root, "duplicates"))).toBe(true)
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
    if (rejected.kind === "rejected-same-format") {
      expect(rejected.storedAt.startsWith(join(root, "duplicates"))).toBe(true)
      expect(existsSync(rejected.storedAt)).toBe(true)
      expect(cache.byPath(rejected.storedAt)).toBeUndefined()
      expect(roomForPath(settings, rejected.storedAt)).toBeNull()
    }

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

  test("same-format duplicate stays recoverable in the vault duplicates folder", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const { settings, cache } = opened
    const original = join(root, "inbox", "keeper.wav")
    writeSineWav(original, { freq: 142 })
    await run(identifyPath(settings, cache, original))
    const sameFormat = join(root, "inbox", "copy.wav")
    writeSineWav(sameFormat, { freq: 142 })
    const bytes = readFileSync(sameFormat)
    const rejected = await run(identifyPath(settings, cache, sameFormat))
    expect(rejected.kind).toBe("rejected-same-format")
    if (rejected.kind !== "rejected-same-format") return
    expect(existsSync(rejected.storedAt)).toBe(true)
    expect(readFileSync(rejected.storedAt).equals(bytes)).toBe(true)
    expect(cache.all().some((track) => track.path === rejected.storedAt)).toBe(false)

    const restored = join(root, "inbox", "restored.wav")
    writeFileSync(restored, readFileSync(rejected.storedAt))
    await run(rebuildIndex(settings, cache))
    expect(cache.byPath(restored)).toBeTruthy()
  })

  test("unplayable files stay put until confirmed, then move to the OS trash", async () => {
    const dataHome = mkdtempSync(join(tmpdir(), "muse-xdg-"))
    const previous = process.env.XDG_DATA_HOME
    process.env.XDG_DATA_HOME = dataHome
    try {
      const root = mkdtempSync(join(dataHome, "vault-"))
      const opened = await run(openResolved({ vaultPath: root }))
      const { settings, cache } = opened
      const junk = join(root, "inbox", "broken.wav")
      writeUnplayable(junk)
      const bytes = readFileSync(junk)
      const result = await run(identifyPath(settings, cache, junk))
      expect(result.kind).toBe("unplayable")
      expect(existsSync(junk)).toBe(true)

      const declined = await run(deleteUnplayable(settings, cache, junk, { confirmed: false }))
      expect(declined.trashed).toBe(false)
      expect(existsSync(junk)).toBe(true)
      expect(cache.byPath(junk)?.path).toBe(junk)

      const trashed = await run(deleteUnplayable(settings, cache, junk, { confirmed: true }))
      expect(trashed.trashed).toBe(true)
      expect(trashed.trashedPath).toBeTruthy()
      expect(existsSync(junk)).toBe(false)
      expect(existsSync(trashed.trashedPath!)).toBe(true)
      expect(readFileSync(trashed.trashedPath!).equals(bytes)).toBe(true)
      expect(trashed.trashedPath!.startsWith(join(dataHome, "Trash", "files"))).toBe(true)
      const info = readFileSync(
        join(dataHome, "Trash", "info", `${trashed.trashedPath!.split("/").at(-1)}.trashinfo`),
        "utf8",
      )
      expect(info).toContain("broken.wav")
      expect(readdirSync(join(root, "cold storage")).filter((name) => name.endsWith(".wav"))).toEqual([])
      expect(cache.byPath(junk)).toBeUndefined()
      expect(cache.all().some((track) => track.path === junk)).toBe(false)

      await run(rebuildIndex(settings, cache))
      expect(cache.all().some((track) => track.path === junk || track.path === trashed.trashedPath)).toBe(false)
    } finally {
      if (previous === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = previous
    }
  })

  test("a confirmed unplayable mark on a playable file trashes it and does not cold-store it", async () => {
    const dataHome = mkdtempSync(join(tmpdir(), "muse-xdg-"))
    const previous = process.env.XDG_DATA_HOME
    process.env.XDG_DATA_HOME = dataHome
    try {
      const root = mkdtempSync(join(dataHome, "vault-"))
      const opened = await run(openResolved({ vaultPath: root }))
      const { settings, cache } = opened
      const file = join(root, "inbox", "judge-me.wav")
      writeSineWav(file, { freq: 180 })
      await run(identifyPath(settings, cache, file))
      const track = cache.byPath(file)
      expect(track?.playable).toBe(true)

      const declined = await run(deleteUnplayable(settings, cache, file, { confirmed: false }))
      expect(declined.trashed).toBe(false)
      expect(existsSync(file)).toBe(true)

      const trashed = await run(deleteUnplayable(settings, cache, file, { confirmed: true }))
      expect(trashed.trashed).toBe(true)
      expect(existsSync(file)).toBe(false)
      expect(existsSync(trashed.trashedPath!)).toBe(true)
      expect(readdirSync(join(root, "cold storage")).filter((name) => name.endsWith(".wav"))).toEqual([])
      expect(cache.all()).toHaveLength(0)

      const restored = await run(restoreFromTrash(settings, cache, file, trashed.trashedPath!))
      expect(restored.restored).toBe(true)
      expect(existsSync(restored.path)).toBe(true)
      expect(cache.byPath(restored.path)?.room).toBe("inbox")
    } finally {
      if (previous === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = previous
    }
  })

  test("moveToCold keeps the file recoverable and does not trash it", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const file = join(root, "inbox", "park.wav")
    writeSineWav(file, { freq: 90 })
    await run(identifyPath(opened.settings, opened.cache, file))
    const dest = await run(moveToCold(opened.settings, opened.cache, file))
    expect(dest.startsWith(join(root, "cold storage"))).toBe(true)
    expect(existsSync(dest)).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(opened.cache.byPath(dest)?.room).toBe("cold")
    expect(opened.cache.byPath(dest)?.keeper).toBe(false)
  })

  test("DJ folder outside the vault keeps metadata in .muse and moves the one audio file", async () => {
    const root = mkdtempSync(join(tmpdir(), "muse-vault-"))
    const dj = mkdtempSync(join(tmpdir(), "muse-dj-outside-"))
    expect(isInside(dj, root)).toBe(false)

    const opened = await run(
      openResolved({
        vaultPath: root,
        collectionPath: join(root, "collection"),
        djLibraryPath: dj,
      }),
    )
    const { settings, cache } = opened
    expect(settings.djLibraryPath).toBe(dj)
    expect(isInside(settings.djLibraryPath!, settings.vaultPath)).toBe(false)

    writeSineWav(join(root, "inbox", "outside.wav"), { freq: 246 })
    await run(identifyInbox(settings, cache))
    const inboxTrack = cache.forView("inbox")[0]!
    await run(addField(settings, { key: "energy", label: "Energy", kind: "string" }))
    const tagged = await run(
      saveMetadata(settings, cache, inboxTrack.path, {
        tags: { title: "Outside", artist: "Dusk", hasCover: false },
        fields: { energy: "9" },
      }),
    )
    const processed = await run(markProcessed(settings, cache, tagged))
    const djPath = await run(setDjLibrary(settings, cache, processed, true))

    expect(djPath.startsWith(dj)).toBe(true)
    expect(existsSync(djPath)).toBe(true)
    expect(existsSync(processed)).toBe(false)
    expect(readdirSync(dj).filter((name) => !name.endsWith(".wav"))).toEqual([])
    expect(existsSync(join(dj, ".muse"))).toBe(false)

    const track = cache.byPath(djPath)!
    expect(track.room).toBe("dj")
    expect(track.fields.energy).toBe("9")
    const yamlPath = join(root, ".muse", "works", `${track.identity}.yaml`)
    expect(existsSync(yamlPath)).toBe(true)
    expect(isInside(yamlPath, join(root, ".muse"))).toBe(true)
    const yaml = parse(readFileSync(yamlPath, "utf8")) as { identity: string; fields: { energy: string } }
    expect(yaml.identity).toBe(track.identity)
    expect(yaml.fields.energy).toBe("9")

    const back = await run(setDjLibrary(settings, cache, djPath, false))
    expect(back.startsWith(join(root, "collection"))).toBe(true)
    expect(existsSync(back)).toBe(true)
    expect(existsSync(djPath)).toBe(false)
    expect(readdirSync(dj).filter((name) => name.endsWith(".wav"))).toEqual([])
    const returned = cache.byPath(back)!
    expect(returned.identity).toBe(track.identity)
    expect(returned.fields.energy).toBe("9")
    expect(returned.room).toBe("collection")
    const yamlAfter = parse(readFileSync(yamlPath, "utf8")) as { fields: { energy: string } }
    expect(yamlAfter.fields.energy).toBe("9")
    expect(cache.forView("collection")).toHaveLength(1)
  })

  test("ingest records a download receipt that is not identity", async () => {
    const { root } = vaultTree()
    const opened = await run(openResolved({ vaultPath: root }))
    const { settings, cache } = opened
    const result = await run(ingestUrl(settings, cache, "https://soundcloud.com/dusk/night-bus"))
    expect(result.kind === "identified" || result.kind === "demoted").toBe(true)
    expect(result.coverEmbedded).toBe(true)
    expect(result.coverNote).toBe("Cover art embedded")
    const track = cache.all()[0]
    expect(track?.receipt).toBe("test:night-bus")
    expect(track?.identity).not.toBe(track?.receipt)
    expect(track?.hasCover).toBe(true)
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
