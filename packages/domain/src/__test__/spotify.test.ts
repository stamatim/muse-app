import { describe, expect, it } from "@effect/vitest"
import { Context, Effect, Fiber, Layer, Redacted, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { readFileSync } from "node:fs"

import { type Pacing, PACING } from "../beatport.ts"
import { Secrets, Spotify } from "../ports.ts"
import { spotifyIdIn } from "../enrichment-rules.ts"
import { spotifyLayer } from "../spotify.ts"

const recorded = (name: string) => readFileSync(new URL(`fixtures/spotify/${name}`, import.meta.url), "utf8")

const ACCOUNTS = "https://accounts.spotify.com/api/token"
const API = "https://api.spotify.com/v1"
const ID = "4uLU6hMCjMI75M1A2tKUQC"
const ISRC = "GBAAA2500001"

const UNPACED: Pacing = { ...PACING, gapMillis: 0, retries: 0 }

type Reply = { readonly status?: number; readonly body?: string; readonly headers?: Record<string, string> }
type Request = { readonly url: URL; readonly init: RequestInit }

/** As documented for the Client Credentials flow. */
const INVALID_CLIENT = { status: 400, body: `{"error":"invalid_client","error_description":"Invalid client"}` }

const answers = (): Record<string, (request: Request) => Reply> => {
  let tokens = 0
  return {
    [`POST ${ACCOUNTS}`]: () => {
      tokens += 1
      return { body: `{"access_token":"access-${tokens}","token_type":"Bearer","expires_in":3600}` }
    },
    [`GET ${API}/tracks/${ID}`]: () => ({ body: recorded("track.json") }),
    [`GET ${API}/search`]: ({ url }) => ({
      body: recorded(url.searchParams.get("q") === `isrc:${ISRC}` ? "by-isrc.json" : "no-isrc.json"),
    }),
  }
}

const bearer = ({ init }: Request) => new Headers(init.headers).get("authorization")

const breathe = Effect.promise(() => new Promise<void>((done) => setTimeout(done, 5)))

const makeSpotify = (pacing: Pacing = UNPACED, kept = new Map<string, string>()) =>
  Effect.sync(() => {
    const replies = answers()
    const requests: Request[] = []
    let isOffline = false
    const secrets = Layer.succeed(Secrets, {
      get: (name) => Effect.sync(() => kept.get(name) ?? null),
      set: (name, value) =>
        Effect.sync(() => {
          if (value === null) kept.delete(name)
          else kept.set(name, value)
        }),
    })
    const start = Effect.map(
      Layer.build(
        spotifyLayer(async (address, init) => {
          const request = { url: new URL(address), init }
          requests.push(request)
          if (isOffline) throw new TypeError("Unable to connect")
          const reply = replies[`${init.method ?? "GET"} ${request.url.origin}${request.url.pathname}`]?.(request)
          if (!reply) return new Response(`{"error":{"status":404,"message":"Resource not found"}}`, { status: 404 })
          return new Response(reply.body ?? "", { status: reply.status ?? 200, headers: reply.headers ?? {} })
        }, pacing).pipe(Layer.provide(secrets), Layer.fresh),
      ),
      (context) => Context.get(context, Spotify),
    )
    return {
      start,
      replies,
      requests,
      kept,
      goOffline: (isDown: boolean) => {
        isOffline = isDown
      },
    }
  })

const connect = (spotify: Spotify["Service"]) => spotify.connect("my-client", Redacted.make("my-secret"))

const connected = (pacing: Pacing = UNPACED) =>
  Effect.gen(function* () {
    const server = yield* makeSpotify(pacing)
    const spotify = yield* server.start
    yield* connect(spotify)
    server.requests.length = 0
    return { ...server, spotify }
  })

const statusOf = (spotify: Spotify["Service"]) => SubscriptionRef.get(spotify.status)

describe("connecting Spotify", () => {
  it.effect("asks for a token with the app’s credentials, and keeps them in the Keychain", () =>
    Effect.gen(function* () {
      const { start, requests, kept } = yield* makeSpotify()
      const spotify = yield* start
      expect(yield* statusOf(spotify)).toEqual({ state: "not connected", clientId: null, unreachable: false })
      yield* connect(spotify)
      const [token] = requests
      expect(token?.init.method).toBe("POST")
      expect(new Headers(token?.init.headers).get("authorization")).toBe(`Basic ${btoa("my-client:my-secret")}`)
      expect(String(token?.init.body)).toBe("grant_type=client_credentials")
      expect(JSON.parse(kept.get("spotify")!)).toEqual({ clientId: "my-client", secret: "my-secret" })
      expect(yield* statusOf(spotify)).toEqual({ state: "connected", clientId: "my-client", unreachable: false })
    }),
  )

  it.effect("refuses credentials Spotify doesn’t take, and keeps nothing", () =>
    Effect.gen(function* () {
      const { start, replies, kept } = yield* makeSpotify()
      replies[`POST ${ACCOUNTS}`] = () => INVALID_CLIENT
      const spotify = yield* start
      const error = yield* Effect.flip(connect(spotify))
      expect(error).toMatchObject({ _tag: "SignInFailed", reason: "wrong login" })
      expect(kept.size).toBe(0)
      expect((yield* statusOf(spotify)).state).toBe("not connected")
    }),
  )

  it.effect("says when Spotify can’t be reached", () =>
    Effect.gen(function* () {
      const { start, goOffline } = yield* makeSpotify()
      goOffline(true)
      const error = yield* Effect.flip(connect(yield* start))
      expect(error).toMatchObject({ _tag: "SignInFailed", reason: "unreachable" })
    }),
  )

  it.effect("a kept app is connected on the next start, and disconnecting forgets it", () =>
    Effect.gen(function* () {
      const kept = new Map([["spotify", JSON.stringify({ clientId: "my-client", secret: "my-secret" })]])
      const server = yield* makeSpotify(UNPACED, kept)
      const spotify = yield* server.start
      expect((yield* statusOf(spotify)).state).toBe("connected")
      expect(yield* spotify.track(ID)).not.toBeNull()
      yield* spotify.disconnect
      expect(kept.size).toBe(0)
      expect((yield* statusOf(spotify)).state).toBe("not connected")
      expect((yield* Effect.flip(spotify.track(ID)))._tag).toBe("CatalogSignedOut")
    }),
  )
})

describe("looking tracks up on Spotify", () => {
  it.effect("by track ID, with the mix in brackets and every artist", () =>
    Effect.gen(function* () {
      const { spotify, requests } = yield* connected()
      const track = yield* spotify.track(ID)
      expect(track).toEqual({
        id: ID,
        title: "Oxbow (Extended Mix)",
        artists: ["Noor Hask", "Ada Vell"],
        remixers: [],
        durationSecs: 412,
        tags: {
          title: "Oxbow (Extended Mix)",
          artist: "Noor Hask, Ada Vell",
          albumArtist: "Noor Hask",
          album: "Oxbow",
          date: "2025-03-01",
          isrc: ISRC,
          label: null,
        },
        cover: "https://i.scdn.co/image/ab67616d0000b273oxbow",
      })
      // The token from connecting.
      expect(requests.map(({ url }) => url.href)).toEqual([`${API}/tracks/${ID}`])
      expect(bearer(requests[0]!)).toBe("Bearer access-1")
    }),
  )

  it.effect("one Spotify doesn’t have is null, and an ID that can’t be one isn’t asked about", () =>
    Effect.gen(function* () {
      const { spotify, requests } = yield* connected()
      expect(yield* spotify.track("0000000000000000000000")).toBeNull()
      expect(yield* spotify.track("../me")).toBeNull()
      expect(requests.map(({ url }) => url.pathname)).toEqual(["/v1/tracks/0000000000000000000000"])
    }),
  )

  it.effect("by ISRC, through a search, keeping only the tracks with that ISRC", () =>
    Effect.gen(function* () {
      const { spotify, requests } = yield* connected()
      const found = yield* spotify.byIsrc(ISRC)
      expect(found.map(({ id, tags }) => [id, tags.album, tags.date])).toEqual([
        ["3n3Ppam7vgaVa1iaRUc9Lp", "Deep Currents 2025", "2025-06"],
        [ID, "Oxbow", "2025-03-01"],
      ])
      const search = requests.at(-1)!.url
      expect(Object.fromEntries(search.searchParams)).toMatchObject({ q: `isrc:${ISRC}`, type: "track" })
      expect(yield* spotify.byIsrc("XXAAA0000000")).toEqual([])
    }),
  )

  it.effect("keeps a token until it runs out, and gets another when one is turned down", () =>
    Effect.gen(function* () {
      const { spotify, requests, replies } = yield* connected()
      yield* spotify.track(ID)
      yield* spotify.track(ID)
      expect(requests.filter(({ url }) => url.href === ACCOUNTS)).toHaveLength(0)
      yield* TestClock.adjust(3_600_000)
      yield* spotify.track(ID)
      expect(requests.filter(({ url }) => url.href === ACCOUNTS)).toHaveLength(1)
      const track = replies[`GET ${API}/tracks/${ID}`]!
      replies[`GET ${API}/tracks/${ID}`] = (request) =>
        bearer(request) === "Bearer access-2"
          ? { status: 401, body: `{"error":{"status":401,"message":"The access token expired"}}` }
          : track(request)
      expect(yield* spotify.track(ID)).not.toBeNull()
      expect(bearer(requests.at(-1)!)).toBe("Bearer access-3")
    }),
  )

  it.effect("an app Spotify stops taking is refused until it is connected again", () =>
    Effect.gen(function* () {
      const { spotify, replies } = yield* connected()
      yield* TestClock.adjust(3_600_000)
      replies[`POST ${ACCOUNTS}`] = () => INVALID_CLIENT
      expect((yield* Effect.flip(spotify.track(ID)))._tag).toBe("CatalogSignedOut")
      expect(yield* statusOf(spotify)).toMatchObject({ state: "refused", clientId: "my-client" })
    }),
  )

  it.effect("says when it can’t be reached, and when it can again", () =>
    Effect.gen(function* () {
      const { spotify, goOffline } = yield* connected()
      goOffline(true)
      expect((yield* Effect.flip(spotify.track(ID)))._tag).toBe("CatalogUnreachable")
      expect((yield* statusOf(spotify)).unreachable).toBe(true)
      goOffline(false)
      yield* spotify.track(ID)
      expect((yield* statusOf(spotify)).unreachable).toBe(false)
    }),
  )

  it.effect("waits as long as Spotify asks when it is too busy, and spaces requests out", () =>
    Effect.gen(function* () {
      const { spotify, requests, replies } = yield* connected({ ...PACING, gapMillis: 500, retries: 2 })
      const track = replies[`GET ${API}/tracks/${ID}`]!
      let busy = 1
      replies[`GET ${API}/tracks/${ID}`] = (request) =>
        busy-- > 0 ? { status: 429, headers: { "retry-after": "3" } } : track(request)
      const fiber = yield* Effect.forkChild(spotify.track(ID))
      yield* breathe
      // Connecting had the last turn.
      expect(requests).toHaveLength(0)
      yield* TestClock.adjust(500)
      yield* breathe
      expect(requests).toHaveLength(1)
      yield* TestClock.adjust(2_999)
      yield* breathe
      expect(requests).toHaveLength(1)
      yield* TestClock.adjust(1)
      yield* breathe
      expect(yield* Fiber.join(fiber)).not.toBeNull()
      expect(requests).toHaveLength(2)
    }),
  )
})

describe("the Spotify track ID a downloader left in a file", () => {
  it("is read from the track’s address or its URI", () => {
    expect(spotifyIdIn([`https://open.spotify.com/track/${ID}?si=abc`])).toBe(ID)
    expect(spotifyIdIn(["https://music.youtube.com/watch?v=x", `spotify:track:${ID}`])).toBe(ID)
    expect(spotifyIdIn([`https://open.spotify.com/intl-de/track/${ID}`])).toBe(ID)
  })

  it("isn’t an album’s, or anything else", () => {
    expect(spotifyIdIn([`https://open.spotify.com/album/${ID}`])).toBeNull()
    expect(spotifyIdIn(["https://example.com/track/4uLU6hMCjMI75M1A2tKUQC"])).toBeNull()
    expect(spotifyIdIn([])).toBeNull()
  })
})
