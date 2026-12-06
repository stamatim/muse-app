import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import { convertWavToAiff } from "@muse/identity"

import { sha256 } from "../journal.ts"
import { type Harness, withHarness } from "./harness.ts"
import { files, filesBecome, libraryRead, type Options, put, seen, staysSo, until } from "./keepers.ts"
import { picture } from "./pictures.ts"

const FIXTURES = new URL("../../../../crates/identity/tests/fixtures/", import.meta.url)

const V2 = "Library/Noor Hask - Oxbow.mp3"
const V3 = "Inbox/WIP/oxbow v3.mp3"
const OLD = "Cold storage/Old versions/Noor Hask - Oxbow.mp3"

const bytes = (muse: Harness, path: string) => sha256(readFileSync(muse.abs(path)))

/** A WIP that came through the Inbox, so the Library knows it is one. */
const wipInLibrary = (muse: Harness, options?: Options, arrival = "Inbox/WIP/oxbow v2.mp3") =>
  Effect.gen(function* () {
    yield* muse.open
    yield* put(muse, arrival, options)
    yield* seen(muse, arrival, (track) => track.lane === "ready")
    const { path } = yield* muse.client.Approve({ path: arrival })
    yield* libraryRead(muse)
    return path
  })

const card = (muse: Harness, path: string) => seen(muse, path, (track) => track.version !== null)

describe("a Version link card", () => {
  it.effect("asks about a new WIP whose artist and title match a WIP in the Library", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, V3, { freq: 441, title: "Oxbow (v3)" })
        const track = yield* card(muse, V3)
        expect(track).toMatchObject({
          lane: "attention",
          version: { path: V2, format: "mp3", title: "Oxbow", artist: "Noor Hask" },
        })
        const refused = yield* Effect.flip(muse.client.Approve({ path: V3 }))
        expect(refused).toMatchObject({ _tag: "NotReady" })
        yield* staysSo(muse, [V2, V3])
      }),
    ),
  )

  it.effect("doesn’t ask about an arrival that isn’t a WIP", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, "Inbox/Other/oxbow v3.mp3", { freq: 441 })
        const track = yield* seen(muse, "Inbox/Other/oxbow v3.mp3")
        expect(track).toMatchObject({ version: null, lane: "ready" })
      }),
    ),
  )

  it.effect("doesn’t ask about a Library track that isn’t a WIP", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse, undefined, "Inbox/Other/oxbow.mp3")
        yield* put(muse, V3, { freq: 441 })
        yield* muse.pass(1_000)
        expect(yield* seen(muse, V3)).toMatchObject({ version: null, lane: "ready" })
      }),
    ),
  )

  it.effect("doesn’t ask about a WIP with another title", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, V3, { freq: 441, title: "Meander" })
        yield* muse.pass(1_000)
        expect(yield* seen(muse, V3)).toMatchObject({ version: null, lane: "ready" })
      }),
    ),
  )
})

describe("linking a new Version", () => {
  it.effect("makes it the Keeper and moves the old one to Cold storage, and can be undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        const old = bytes(muse, V2)
        yield* put(muse, V3, { freq: 441, title: "Oxbow v3" })
        yield* card(muse, V3)
        const moved = yield* muse.client.ResolveVersion({ path: V3, choice: "link", version: V2 })
        const v3 = "Library/Noor Hask - Oxbow v3.mp3"
        expect(moved.path).toBe(v3)
        yield* filesBecome(muse, [v3, OLD])
        expect(bytes(muse, OLD)).toBe(old)
        expect((yield* muse.history)[0]).toMatchObject({
          action: "link",
          from: V3,
          to: v3,
          replaced: V2,
          state: "done",
          undoable: true,
        })
        yield* until(
          muse,
          "Cold storage says why",
          Effect.map(muse.coldStorage, (tracks) => tracks.some(({ reason }) => reason === "version")),
        )

        yield* muse.client.Undo({ entry: null })
        yield* filesBecome(muse, [V2, V3])
        expect(bytes(muse, V2)).toBe(old)
        // It is asked again.
        yield* card(muse, V3)
      }),
    ),
  )

  it.effect("waits for its Required fields, then replaces the old one on its own", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, V3, { freq: 441, title: "Oxbow", cover: null })
        yield* card(muse, V3)
        const moved = yield* muse.client.ResolveVersion({ path: V3, choice: "link", version: V2 })
        expect(moved.path).toBe(V3)
        const track = yield* seen(muse, V3, ({ version }) => version === null)
        expect(track.missing.map(({ field }) => field)).toEqual(["Cover"])
        yield* staysSo(muse, [V2, V3])

        yield* muse.client.SetCover({ path: V3, image: yield* picture("jpeg", 800, 800) })
        yield* filesBecome(muse, [V2, OLD])
        expect(bytes(muse, V2)).not.toBe(bytes(muse, OLD))
      }),
    ),
  )

  it.effect("asks first, on an Upgrade available card, when rekordbox has the old one", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        muse.setRekordbox([V2])
        yield* put(muse, V3, { freq: 441, title: "Oxbow" })
        yield* card(muse, V3)
        yield* muse.client.ResolveVersion({ path: V3, choice: "link", version: V2 })
        const track = yield* seen(muse, V3, ({ swap }) => swap !== null)
        expect(track).toMatchObject({ version: null, lane: "attention", keeper: { path: V2 } })
        yield* staysSo(muse, [V2, V3])
        yield* muse.client.ResolveCard({ path: V3, choice: "swap", keeper: track.keeper! })
        yield* filesBecome(muse, [V2, OLD])
      }),
    ),
  )

  it.effect("is refused when the card would show something else now", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, V3, { freq: 441 })
        yield* card(muse, V3)
        const refused = yield* Effect.flip(
          muse.client.ResolveVersion({ path: V3, choice: "link", version: "Library/another.mp3" }),
        )
        expect(refused).toMatchObject({ _tag: "NotReady" })
        yield* staysSo(muse, [V2, V3])
      }),
    ),
  )
})

describe("keeping a WIP apart from a Version", () => {
  it.effect("lets both into the Library as two Works, and can be undone", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse)
        yield* put(muse, V3, { freq: 441, title: "Oxbow" })
        yield* card(muse, V3)
        yield* muse.client.ResolveVersion({ path: V3, choice: "separate", version: V2 })
        yield* seen(muse, V3, (track) => track.version === null && track.lane === "ready")
        expect((yield* muse.history)[0]).toMatchObject({ action: "separate", from: V3, to: V3, undoable: true })
        expect(muse.works().join()).toContain("separate")

        yield* muse.client.Undo({ entry: null })
        yield* card(muse, V3)
        expect(muse.works().join()).not.toContain("separate")

        yield* muse.client.ResolveVersion({ path: V3, choice: "separate", version: V2 })
        yield* seen(muse, V3, (track) => track.lane === "ready")
        // Its name is taken by the other, so it can't be approved as it is.
        const refused = yield* Effect.flip(muse.client.Approve({ path: V3 }))
        expect(refused).toMatchObject({ _tag: "NameTaken" })
        yield* muse.client.EditTags({ path: V3, edits: { title: "Oxbow (Night)" } })
        const night = yield* seen(muse, V3, (track) => track.tags.title === "Oxbow (Night)")
        yield* muse.client.Approve({ path: night.path })
        yield* filesBecome(muse, [V2, "Library/Noor Hask - Oxbow (Night).mp3"])
      }),
    ),
  )
})

describe("a WIP WAV", () => {
  const WAV = "Inbox/WIP/oxbow.wav"
  const AIFF = "Library/Noor Hask - Oxbow.aiff"
  const KEPT = "Cold storage/Replaced/oxbow.wav"

  it.effect("goes into the Library as an AIFF with its tags, and the WAV to Cold storage", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, WAV)
        const track = yield* seen(muse, WAV, ({ lane }) => lane === "ready")
        expect(track.targetName).toBe("Noor Hask - Oxbow.aiff")
        const wav = bytes(muse, WAV)
        const moved = yield* muse.client.Approve({ path: WAV })
        expect(moved.path).toBe(AIFF)
        yield* filesBecome(muse, [AIFF, KEPT])
        expect(bytes(muse, KEPT)).toBe(wav)
        const made = yield* muse.engine.readTags(muse.abs(AIFF))
        expect(made).toMatchObject({ title: "Oxbow", artist: "Noor Hask", hasCover: true })
        expect(yield* muse.engine.readCover(muse.abs(AIFF))).not.toBe(null)
        expect((yield* muse.history)[0]).toMatchObject({ action: "approve", from: WAV, to: AIFF, replaced: null })
        expect(muse.identity.conversions()).toBe(1)
        yield* until(
          muse,
          "the Library lists the AIFF",
          Effect.map(muse.library, (tracks) => tracks.some(({ path, format }) => path === AIFF && format === "aiff")),
        )

        yield* muse.client.Undo({ entry: null })
        yield* filesBecome(muse, [WAV])
        expect(bytes(muse, WAV)).toBe(wav)
      }),
    ),
  )

  it.effect("that can’t be converted without loss stays where it is", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, WAV)
        yield* seen(muse, WAV, ({ lane }) => lane === "ready")
        muse.identity.refuseToConvert(muse.abs(WAV))
        const refused = yield* Effect.flip(muse.client.Approve({ path: WAV }))
        expect(refused).toMatchObject({ _tag: "ChangeFailed" })
        yield* staysSo(muse, [WAV])
      }),
    ),
  )

  it.effect("from another Source stays a WAV", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, "Inbox/Other/oxbow.wav")
        yield* seen(muse, "Inbox/Other/oxbow.wav", ({ lane }) => lane === "ready")
        yield* muse.client.Approve({ path: "Inbox/Other/oxbow.wav" })
        yield* filesBecome(muse, ["Library/Noor Hask - Oxbow.wav"])
        expect(muse.identity.conversions()).toBe(0)
      }),
    ),
  )

  it.effect("linked as a new Version takes the old one’s name, and both come back on undo", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* wipInLibrary(muse, undefined, "Inbox/WIP/oxbow v2.aiff")
        const old = bytes(muse, AIFF)
        yield* put(muse, WAV, { freq: 441, title: "Oxbow" })
        yield* card(muse, WAV)
        const moved = yield* muse.client.ResolveVersion({ path: WAV, choice: "link", version: AIFF })
        expect(moved.path).toBe(AIFF)
        const aside = "Cold storage/Old versions/Noor Hask - Oxbow.aiff"
        yield* filesBecome(muse, [AIFF, aside, KEPT])
        expect(bytes(muse, aside)).toBe(old)
        expect((yield* muse.history)[0]).toMatchObject({ action: "link", from: WAV, to: AIFF, replaced: AIFF })

        yield* muse.client.Undo({ entry: null })
        yield* filesBecome(muse, [AIFF, WAV])
        expect(bytes(muse, AIFF)).toBe(old)
      }),
    ),
  )

  it.effect("cut off halfway by a crash is put back on the next start", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* put(muse, WAV)
        yield* seen(muse, WAV, ({ lane }) => lane === "ready")
        const wav = bytes(muse, WAV)
        // The journal entry, the AIFF, its cover and tags, and its move into place: then it dies.
        muse.crashAfterWrites(5)
        yield* Effect.forkChild(muse.client.Approve({ path: WAV }))
        yield* until(muse, "the crash", Effect.sync(muse.hasCrashed))
        yield* muse.recover
        yield* muse.open
        yield* filesBecome(muse, [WAV])
        expect(bytes(muse, WAV)).toBe(wav)
        expect((yield* muse.history)[0]).toMatchObject({ state: "failed" })
      }),
    ),
  )

  it.effect.each([1, 2, 3, 4])(
    "undone, cut off after %i writes, leaves the track in the Inbox or the Library",
    (writes) =>
      withHarness((muse) =>
        Effect.gen(function* () {
          yield* muse.open
          yield* put(muse, WAV)
          yield* seen(muse, WAV, ({ lane }) => lane === "ready")
          const wav = bytes(muse, WAV)
          yield* muse.client.Approve({ path: WAV })
          yield* filesBecome(muse, [AIFF, KEPT])
          muse.crashAfterWrites(writes)
          yield* Effect.forkChild(muse.client.Undo({ entry: null }))
          yield* until(muse, "the crash", Effect.sync(muse.hasCrashed))
          yield* muse.recover
          yield* muse.open
          yield* muse.pass(2_000)
          const left = files(muse)
          expect(left.includes(WAV) || left.includes(AIFF), left.join()).toBe(true)
          // The WAV, which holds the audio, is never lost.
          const wavNow = left.find((path) => path.endsWith(".wav"))
          expect(wavNow && bytes(muse, wavNow)).toBe(wav)
        }),
      ),
  )

  it.effect("with the real native module, becomes an AIFF of the very same audio", () =>
    withHarness(
      (muse) =>
        Effect.gen(function* () {
          yield* muse.open
          mkdirSync(dirname(muse.abs(WAV)), { recursive: true })
          copyFileSync(new URL("song.wav", FIXTURES), muse.abs(WAV))
          yield* muse.engine.writeTags(muse.abs(WAV), { title: "Oxbow", artist: "Noor Hask", hasCover: false })
          yield* muse.engine.writeCover(muse.abs(WAV), "image/jpeg", yield* picture("jpeg", 1000, 1000))
          muse.emit(WAV)
          yield* seen(muse, WAV, ({ lane }) => lane === "ready")
          yield* muse.client.Approve({ path: WAV })
          yield* filesBecome(muse, [AIFF, KEPT])
          const [made, kept] = yield* Effect.all([muse.engine.probe(muse.abs(AIFF)), muse.engine.probe(muse.abs(KEPT))])
          expect(made.format).toBe("aiff")
          expect(made.pcmSha256).toBe(kept.pcmSha256)
          expect(made.tags).toMatchObject({ title: "Oxbow", artist: "Noor Hask", hasCover: true })
          // The same samples as a conversion made by hand.
          convertWavToAiff(muse.abs(KEPT), muse.abs("by hand.aiff"))
          expect((yield* muse.engine.probe(muse.abs("by hand.aiff"))).pcmSha256).toBe(made.pcmSha256)
        }),
      { native: true },
    ),
  )
})
