import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { copyFileSync } from "node:fs"
import type { InboxTrack, LibraryTrack } from "@muse/contract"

import type { AudioTags } from "../types.ts"
import { type Harness, withHarness } from "./harness.ts"
import { picture } from "./pictures.ts"

const TONE = new URL("../../../../crates/identity/tests/fixtures/tone.mp3", import.meta.url)
const INBOX = "Inbox/WIP/tone.mp3"
const SHELVED = "Library/Noor Hask - Oxbow.mp3"
const TAGS: AudioTags = {
  title: "Oxbow",
  artist: "Noor Hask",
  album: "Demos",
  label: "Undertow",
  catalogNumber: "UND001",
  hasCover: false,
}

/** The real native module keeps tags in each file. */
const native = { native: true }

/** Approves one track into the Library and waits until the Library shows it. */
const shelve = (muse: Harness) =>
  Effect.gen(function* () {
    yield* muse.open
    copyFileSync(TONE, muse.abs(INBOX))
    yield* muse.engine.writeTags(muse.abs(INBOX), TAGS)
    yield* muse.engine.writeCover(muse.abs(INBOX), "image/jpeg", yield* picture("jpeg", 800, 800))
    muse.emit(INBOX)
    yield* muse.inboxWhen((s) => s.tracks.some((t) => t.path === INBOX && t.lane === "ready"))
    const { path } = yield* muse.client.Approve({ path: INBOX })
    expect(path).toBe(SHELVED)
    return yield* libraryWhen(muse, (tracks) => tracks.some((t) => t.path === SHELVED))
  })

const libraryWhen = (muse: Harness, check: (tracks: readonly LibraryTrack[]) => boolean) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 60; turn++) {
      const tracks = yield* muse.library
      if (check(tracks)) return tracks
      yield* muse.pass(500)
    }
    throw new Error(`The Library never looked right. Last: ${JSON.stringify(yield* muse.library, null, 2)}`)
  })

/** The inspector's view of a Library track, once it looks right. */
const shownWhen = (muse: Harness, path: string, check: (track: InboxTrack | null) => boolean) =>
  Effect.gen(function* () {
    let last: InboxTrack | null = null
    for (let turn = 0; turn < 60; turn++) {
      const [first] = yield* muse.client.WatchLibraryTrack({ path }).pipe(Stream.take(1), Stream.runCollect)
      last = first ?? null
      if (check(last)) return last
      yield* muse.pass(500)
    }
    throw new Error(`The track never looked right. Last: ${JSON.stringify(last, null, 2)}`)
  })

describe("the Library", () => {
  it.effect("lists each track with what search covers: title, artist, label and catalog number", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          const [track] = yield* shelve(muse)
          expect(track).toMatchObject({
            path: SHELVED,
            fileName: "Noor Hask - Oxbow.mp3",
            title: "Oxbow",
            artist: "Noor Hask",
            label: "Undertow",
            catalogNumber: "UND001",
            format: "mp3",
          })
        }),
      native,
    ),
  )

  it.effect("shows a track to the inspector with its Source and Origins", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          const shown = yield* shownWhen(muse, SHELVED, (t) => t !== null)
          expect(shown).toMatchObject({
            path: SHELVED,
            source: "WIP",
            state: "read",
            tags: { title: "Oxbow", artist: "Noor Hask", label: "Undertow" },
            origins: { title: "File", label: "File", isrc: null },
            match: null,
            keeper: null,
          })
        }),
      native,
    ),
  )

  it.effect("shows nothing for a path that isn't in the Library", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          expect(yield* shownWhen(muse, "Library/gone.mp3", () => true)).toBeNull()
          expect(yield* shownWhen(muse, "Library/../secret.mp3", () => true)).toBeNull()
        }),
      native,
    ),
  )
})

describe("editing a Library track", () => {
  it.effect("writes the file in place, shows You, and is journaled", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          const before = yield* muse.engine.probe(muse.abs(SHELVED))
          const edited = yield* muse.client.EditTags({ path: SHELVED, edits: { label: "Riverside", album: null } })
          expect(edited).not.toBeNull()

          expect(yield* muse.engine.readTags(muse.abs(SHELVED))).toEqual({
            ...before.tags,
            label: "Riverside",
            album: undefined,
          })
          expect((yield* muse.engine.probe(muse.abs(SHELVED))).pcmSha256).toBe(before.pcmSha256)
          // Never renamed: rekordbox finds its files by name.
          expect(muse.list("Library")).toEqual(["Noor Hask - Oxbow.mp3"])

          yield* shownWhen(muse, SHELVED, (t) => t?.tags.label === "Riverside")
          expect(yield* shownWhen(muse, SHELVED, (t) => t?.origins.label === "You")).toMatchObject({
            origins: { label: "You", album: "You", title: "File" },
          })
          yield* libraryWhen(muse, (tracks) => tracks[0]?.label === "Riverside")

          expect((yield* muse.history)[0]).toMatchObject({
            action: "edit",
            from: SHELVED,
            to: SHELVED,
            undoable: true,
          })
          expect((yield* muse.history)[0]!.id).toBe(edited!.entry)
        }),
      native,
    ),
  )

  it.effect("is undone like any other edit", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          const before = yield* muse.engine.readTags(muse.abs(SHELVED))
          yield* muse.client.EditTags({ path: SHELVED, edits: { title: "Oxbow (Edit)" } })
          expect(yield* muse.client.Undo({ entry: null })).toMatchObject({ action: "edit", count: 1, refused: [] })
          expect(yield* muse.engine.readTags(muse.abs(SHELVED))).toEqual(before)
          yield* shownWhen(muse, SHELVED, (t) => t?.tags.title === "Oxbow" && t.origins.title === "File")
          yield* libraryWhen(muse, (tracks) => tracks[0]?.title === "Oxbow")
        }),
      native,
    ),
  )

  it.effect("can hand a value back to the file, journaled", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          yield* muse.client.EditTags({ path: SHELVED, edits: { title: "Mine" } })
          yield* shownWhen(muse, SHELVED, (t) => t?.origins.title === "You")
          const used = yield* muse.client.UseValue({ path: SHELVED, field: "title", origin: "File" })
          expect((yield* muse.history)[0]).toMatchObject({ id: used!.entry, action: "edit", to: SHELVED })
          yield* shownWhen(muse, SHELVED, (t) => t?.tags.title === "Mine" && t.origins.title === "File")
        }),
      native,
    ),
  )

  it.effect("is the only change a Library path takes: nothing that moves it or asks a catalog", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          const keeper = {
            path: SHELVED,
            format: "mp3",
            files: [SHELVED],
            rekordbox: { state: "clear" as const, machines: [], unreadable: [], behind: [], paths: [] },
          }
          for (const choice of ["keep", "swap"] as const) {
            const refused = yield* Effect.flip(muse.client.ResolveCard({ path: SHELVED, choice, keeper }))
            expect(refused._tag).toBe("NotReady")
          }
          expect((yield* Effect.flip(muse.client.Approve({ path: SHELVED })))._tag).toBe("NotReady")
          expect((yield* Effect.flip(muse.client.ResolveMatch({ path: SHELVED, id: null })))._tag).toBe("NotReady")
          expect(muse.list("Library")).toEqual(["Noor Hask - Oxbow.mp3"])
          expect(yield* muse.history).toHaveLength(1)
        }),
      native,
    ),
  )

  it.effect("is refused for a file that isn't in the Library", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* shelve(muse)
          const error = yield* Effect.flip(muse.client.EditTags({ path: "Library/gone.mp3", edits: { title: "X" } }))
          expect(error._tag).toBe("NotReady")
          const outside = yield* Effect.flip(muse.client.EditTags({ path: "Library/../x.mp3", edits: { title: "X" } }))
          expect(outside._tag).toBe("NotReady")
        }),
      native,
    ),
  )
})
