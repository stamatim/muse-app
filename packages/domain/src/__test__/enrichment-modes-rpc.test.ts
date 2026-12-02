import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { EnrichmentStatus, InboxState } from "@muse/contract"

import type { CatalogTrack } from "../ports.ts"
import { type Harness, withHarness } from "./harness.ts"
import { put } from "./keepers.ts"
import { picture } from "./pictures.ts"

const PATH = "Inbox/Downtify/oxbow.mp3"
const OTHER = "Inbox/Beatport/other.aiff"
const ISRC = "GBAAA2500001"
const COVER = "https://geo-media.beatport.com/image_size/1400x1400/oxbow.jpg"

type Track = InboxState["tracks"][number]

const OXBOW: CatalogTrack = {
  id: "101",
  title: "Oxbow",
  artists: ["Noor Hask"],
  remixers: [],
  durationSecs: 1,
  tags: { title: "Oxbow", artist: "Noor Hask", label: "Undertow", isrc: ISRC },
  cover: null,
}

/** A track with every Required field, so only Enrichment holds it back. */
const place = (muse: Harness, path = PATH, freq = 440) =>
  Effect.gen(function* () {
    yield* put(muse, path, { freq })
    yield* muse.engine.writeTags(muse.abs(path), {
      title: "Oxbow",
      artist: "Noor Hask",
      isrc: ISRC,
      label: "Undertow",
      hasCover: true,
    })
  })

const trackWhen = (muse: Harness, check: (track: Track) => boolean, path = PATH) =>
  muse
    .inboxWhen((s) => s.tracks.some((t) => t.path === path && check(t)))
    .pipe(Effect.map((s) => s.tracks.find((t) => t.path === path)!))

const now = (muse: Harness, path = PATH) =>
  Effect.map(muse.currentInbox, (s) => s.tracks.find((track) => track.path === path)!)

const enrichment = (muse: Harness) =>
  Effect.suspend(() => muse.client.WatchEnrichment().pipe(Stream.take(1), Stream.runCollect)).pipe(
    Effect.map(([first]): EnrichmentStatus => first!),
  )

const isRead = (track: Track) => track.state === "read"

/** Signed in, in `mode`, with OXBOW on Beatport. */
const inMode = (muse: Harness, mode: EnrichmentStatus["mode"]) =>
  Effect.gen(function* () {
    muse.beatport.has([OXBOW])
    yield* muse.open
    yield* muse.beatport.signIn
    yield* muse.client.SetEnrichmentMode({ mode })
  })

/** A track that has been read and then left alone for a while. */
const leftAlone = (muse: Harness, path = PATH) =>
  Effect.gen(function* () {
    yield* trackWhen(muse, isRead, path)
    yield* muse.pass(5_000)
    return yield* now(muse, path)
  })

describe("Enrichment modes", () => {
  it.effect("is automatic until the user says otherwise", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect(yield* enrichment(muse)).toEqual({ mode: "automatic", waiting: [] })
        muse.beatport.has([OXBOW])
        yield* muse.open
        yield* muse.beatport.signIn
        expect(yield* enrichment(muse)).toEqual({ mode: "automatic", waiting: [] })
        yield* place(muse)
        yield* trackWhen(muse, (t) => t.match?.state === "matched" && t.lane === "ready")
      }),
    ),
  )

  it.effect("only when I ask: nothing is looked up until then, and then all that is there", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* inMode(muse, "manual")
        yield* place(muse)
        expect(yield* leftAlone(muse)).toMatchObject({ lane: null, match: { state: "waiting" } })
        expect(muse.beatport.asked).toEqual([])
        expect(yield* enrichment(muse)).toEqual({ mode: "manual", waiting: [PATH] })
        yield* muse.client.OpenedInbox()
        yield* muse.pass(5_000)
        expect(muse.beatport.asked).toEqual([])

        yield* muse.client.EnrichNow()
        yield* trackWhen(muse, (t) => t.match?.state === "matched" && t.lane === "ready")
        expect(yield* enrichment(muse)).toEqual({ mode: "manual", waiting: [] })

        const asked = muse.beatport.asked.length
        yield* place(muse, OTHER, 500)
        expect(yield* leftAlone(muse, OTHER)).toMatchObject({ lane: null, match: { state: "waiting" } })
        expect(muse.beatport.asked).toHaveLength(asked)
        expect(yield* enrichment(muse)).toEqual({ mode: "manual", waiting: [OTHER] })
      }),
    ),
  )

  it.effect("when I open the Inbox: what is there then, and arrivals the next time", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* inMode(muse, "on open")
        yield* place(muse)
        expect(yield* leftAlone(muse)).toMatchObject({ match: { state: "waiting" } })
        expect(muse.beatport.asked).toEqual([])

        yield* muse.client.OpenedInbox()
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
        yield* place(muse, OTHER, 500)
        expect(yield* leftAlone(muse, OTHER)).toMatchObject({ match: { state: "waiting" } })

        yield* muse.client.OpenedInbox()
        yield* trackWhen(muse, (t) => t.match?.state === "matched", OTHER)
      }),
    ),
  )

  it.effect("going back to automatic looks up what waited", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* inMode(muse, "manual")
        yield* place(muse)
        yield* leftAlone(muse)
        yield* muse.client.SetEnrichmentMode({ mode: "automatic" })
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
      }),
    ),
  )

  it.effect("what was asked for waits while Beatport is down, and is looked up once it is back", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* inMode(muse, "manual")
        yield* place(muse)
        yield* leftAlone(muse)
        muse.beatport.goDown(true)
        yield* muse.client.EnrichNow()
        yield* muse.pass(5_000)
        // Muse has it in hand: it doesn't wait for the user any more.
        expect(yield* now(muse)).toMatchObject({ match: { state: "waiting" } })
        expect(yield* enrichment(muse)).toEqual({ mode: "manual", waiting: [] })
        muse.beatport.goDown(false)
        yield* muse.pass(60_000)
        yield* trackWhen(muse, (t) => t.match?.state === "matched")
        expect(yield* enrichment(muse)).toEqual({ mode: "manual", waiting: [] })
      }),
    ),
  )

  it.effect("a match picked by hand gets its cover, whatever the mode", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        const cover = yield* picture("jpeg", 1400, 1400)
        muse.beatport.cover(COVER, cover)
        yield* inMode(muse, "manual")
        muse.beatport.has([
          { ...OXBOW, id: "1", cover: COVER },
          { ...OXBOW, id: "2", title: "Oxbow (Dub)" },
        ])
        yield* place(muse)
        yield* leftAlone(muse)
        expect(yield* muse.client.FindMatches({ path: PATH, text: "Oxbow" })).toBe(2)
        yield* trackWhen(muse, (t) => t.match?.state === "pick")
        yield* muse.client.ResolveMatch({ path: PATH, id: "1" })
        const track = yield* trackWhen(muse, (t) => t.coverOrigin === "Beatport")
        expect(track.coverSide).toBe(1400)
      }),
    ),
  )

  it.effect("is kept in .muse, for every run", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        yield* muse.client.SetEnrichmentMode({ mode: "on open" })
        expect(muse.read(".muse/settings.yaml")).toContain("enrichment: on open")
        yield* muse.restart
        expect((yield* enrichment(muse)).mode).toBe("on open")
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        const seen = yield* other.client.WatchEnrichment().pipe(Stream.take(1), Stream.runCollect)
        expect(seen[0]?.mode).toBe("on open")
      }),
    ),
  )

  it.effect("a setting Muse doesn’t know is automatic", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        muse.place(".muse/settings.yaml", "enrichment: sometimes\n# mine\nother: kept\n")
        yield* muse.open
        expect((yield* enrichment(muse)).mode).toBe("automatic")
        yield* muse.client.SetEnrichmentMode({ mode: "manual" })
        expect(muse.read(".muse/settings.yaml")).toBe("enrichment: manual\n# mine\nother: kept\n")
      }),
    ),
  )

  it.effect("only the Writer changes it, or asks", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        yield* muse.open
        const other = yield* muse.also("Mini")
        yield* other.client.OpenVault({ path: muse.vault })
        const errors = yield* Effect.all([
          Effect.flip(other.client.SetEnrichmentMode({ mode: "manual" })),
          Effect.flip(other.client.EnrichNow()),
        ])
        expect(errors.map(({ _tag }) => _tag)).toEqual(["NotWriter", "NotWriter"])
        yield* other.client.OpenedInbox()
      }),
    ),
  )

  it.effect("without a vault there is nothing to change", () =>
    withHarness((muse) =>
      Effect.gen(function* () {
        expect((yield* Effect.flip(muse.client.SetEnrichmentMode({ mode: "manual" })))._tag).toBe("NotReady")
        expect((yield* Effect.flip(muse.client.EnrichNow()))._tag).toBe("NotReady")
      }),
    ),
  )
})
