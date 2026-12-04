import { describe, expect, it } from "@effect/vitest"
import { Context, Effect, Fiber, Layer, PubSub, Redacted, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { readFileSync } from "node:fs"

import { beatportLayer, type Pacing, PACING } from "../beatport.ts"
import { Beatport, Secrets, SecretsFailed } from "../ports.ts"

const recorded = (name: string) => readFileSync(new URL(`fixtures/beatport/${name}`, import.meta.url), "utf8")

const API = "https://api.beatport.com/v4"
const TRACK = `${API}/catalog/tracks/23011269/`
const WWW = "https://www.beatport.com"
const TRACK_PAGE = `${WWW}/track/greece-2000/23011269`

/** Every request at once, as the tests that aren't about pacing want them. */
const UNPACED: Pacing = { ...PACING, gapMillis: 0, retries: 0 }

type Reply = { readonly status?: number; readonly body?: string; readonly headers?: Record<string, string> }
type Request = { readonly url: URL; readonly init: RequestInit }

/** What Beatport answers, by method and address. Sign-in works unless a test says otherwise. */
const answers = (): Record<string, (request: Request) => Reply> => {
  let tokens = 0
  return {
    [`GET ${API}/docs/`]: () => ({ body: recorded("docs.html") }),
    [`GET https://api.beatport.com/static/btprt/97c81abf388d4876dadb.js`]: () => ({ body: recorded("config.js.txt") }),
    [`POST ${API}/auth/login/`]: () => ({
      body: `{"username":"noor","email":"noor@example.com"}`,
      headers: { "set-cookie": "sessionid=abc; Path=/; HttpOnly" },
    }),
    [`GET ${API}/auth/o/authorize/`]: () => ({
      status: 302,
      headers: { location: "/v4/auth/o/post-message/?code=the-code" },
    }),
    [`POST ${API}/auth/o/token/`]: () => {
      tokens += 1
      return {
        body: `{"access_token":"access-${tokens}","refresh_token":"refresh-${tokens}","expires_in":600,"token_type":"Bearer","scope":"app:docs user:dj"}`,
      }
    },
    [`GET ${TRACK}`]: () => ({ body: recorded("track.json") }),
    [`GET ${API}/catalog/tracks/`]: () => ({ body: recorded("by-isrc.json") }),
    [`GET ${API}/catalog/search/`]: () => ({ body: recorded("search.json") }),
  }
}

const bearer = ({ init }: Request) => new Headers(init.headers).get("authorization")

/** Real time, whatever the test clock says: lets a request that has been sent come back. */
const breathe = Effect.promise(() => new Promise<void>((done) => setTimeout(done, 5)))

const makeBeatportPaced = (pacing: Pacing) =>
  Effect.sync(() => {
    const replies = answers()
    const requests: Request[] = []
    const kept = new Map<string, string>()
    let isOffline = false
    let isLocked = false
    const secrets = Layer.succeed(Secrets, {
      get: (name) => Effect.sync(() => kept.get(name) ?? null),
      set: (name, value) =>
        Effect.suspend(() => {
          if (isLocked) return Effect.fail(new SecretsFailed({ cause: "locked" }))
          if (value === null) kept.delete(name)
          else kept.set(name, value)
          return Effect.void
        }),
    })
    const start = Effect.map(
      Layer.build(
        beatportLayer(async (address, init) => {
          const request = { url: new URL(address), init }
          requests.push(request)
          if (isOffline) throw new TypeError("Unable to connect")
          const reply = replies[`${init.method ?? "GET"} ${request.url.origin}${request.url.pathname}`]?.(request)
          // What Beatport's site sends a client it doesn't trust.
          if (!reply && request.url.origin === WWW) return new Response(recorded("challenge.html"), { status: 403 })
          if (!reply) return new Response("not found", { status: 404 })
          return new Response(reply.body ?? "", { status: reply.status ?? 200, headers: reply.headers ?? {} })
        }, pacing).pipe(Layer.provide(secrets), Layer.fresh),
      ),
      (context) => Context.get(context, Beatport),
    )
    return {
      start,
      replies,
      requests,
      kept,
      goOffline: () => {
        isOffline = true
      },
      lockKeychain: () => {
        isLocked = true
      },
    }
  })

const makeBeatport = makeBeatportPaced(UNPACED)

const signIn = (beatport: Beatport["Service"]) => beatport.signIn("noor", Redacted.make("hunter2"))

const signedInPaced = (pacing: Pacing) =>
  Effect.gen(function* () {
    const server = yield* makeBeatportPaced(pacing)
    const beatport = yield* server.start
    yield* signIn(beatport)
    server.requests.length = 0
    return { ...server, beatport }
  })

const signedIn = signedInPaced(UNPACED)

const statusOf = (beatport: Beatport["Service"]) => SubscriptionRef.get(beatport.status)

describe("signing in to Beatport", () => {
  it.effect("goes the docs page’s way, and keeps the tokens but not the password", () =>
    Effect.gen(function* () {
      const { start, requests, kept } = yield* makeBeatport
      const beatport = yield* start
      expect((yield* statusOf(beatport)).state).toBe("signed out")
      yield* signIn(beatport)
      expect(yield* statusOf(beatport)).toEqual({
        state: "signed in",
        username: "noor",
        unreachable: false,
        fallback: false,
      })

      const [login, authorize, token] = requests.slice(2)
      expect(JSON.parse(login!.init.body as string)).toEqual({ username: "noor", password: "hunter2" })
      expect(new Headers(authorize!.init.headers).get("cookie")).toBe("sessionid=abc")
      expect(Object.fromEntries(authorize!.url.searchParams)).toEqual({
        response_type: "code",
        client_id: "0GIvkCltVIuPkkwSJHp6NDb3s0potTjLBQr388Dd",
        redirect_uri: `${API}/auth/o/post-message/`,
      })
      expect(String(token!.init.body)).toContain("grant_type=authorization_code&code=the-code")
      const [secret] = kept.values()
      expect(secret).toContain("refresh-1")
      expect(secret).not.toContain("hunter2")
    }),
  )

  it.effect("is remembered by the next run", () =>
    Effect.gen(function* () {
      const { start, requests } = yield* makeBeatport
      yield* signIn(yield* start)
      requests.length = 0
      const beatport = yield* start
      expect(yield* statusOf(beatport)).toMatchObject({ state: "signed in", username: "noor" })
      yield* beatport.track("23011269")
      expect(requests.map(bearer)).toEqual(["Bearer access-1"])
    }),
  )

  it.effect("signing out forgets it", () =>
    Effect.gen(function* () {
      const { beatport, start, kept } = yield* signedIn
      yield* beatport.signOut
      expect([...kept]).toEqual([])
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogSignedOut")
      expect((yield* statusOf(yield* start)).state).toBe("signed out")
    }),
  )

  it.effect.each([
    ["wrong login", "POST", "/auth/login/", { status: 403, body: `"Incorrect username or password."` }],
    ["wrong login", "POST", "/auth/login/", { status: 400, body: `{"username":["This field may not be blank."]}` }],
    ["unreachable", "POST", "/auth/login/", { status: 503 }],
    ["not understood", "GET", "/docs/", { body: "<html></html>" }],
    ["not understood", "GET", "/auth/o/authorize/", { status: 302, headers: { location: "/v4/auth/login/?next=x" } }],
    ["not understood", "POST", "/auth/o/token/", { status: 400, body: `{"error": "invalid_grant"}` }],
    ["not understood", "POST", "/auth/o/token/", { body: `{"token":"?"}` }],
  ] as const)("%s: %s %s", ([reason, method, path, reply]) =>
    Effect.gen(function* () {
      const { start, replies, kept } = yield* makeBeatport
      replies[`${method} ${API}${path}`] = () => reply
      const beatport = yield* start
      expect(yield* Effect.flip(signIn(beatport))).toMatchObject({ _tag: "SignInFailed", reason })
      expect((yield* statusOf(beatport)).state).toBe("signed out")
      expect([...kept]).toEqual([])
    }),
  )

  it.effect("offline, or with a locked Keychain, it fails", () =>
    Effect.gen(function* () {
      const server = yield* makeBeatport
      const beatport = yield* server.start
      server.lockKeychain()
      expect((yield* Effect.flip(signIn(beatport))).reason).toBe("not kept")
      server.goOffline()
      expect((yield* Effect.flip(signIn(beatport))).reason).toBe("unreachable")
      expect((yield* statusOf(beatport)).state).toBe("signed out")
    }),
  )

  it.effect("a kept sign-in that is damaged counts as none", () =>
    Effect.gen(function* () {
      const { start, kept } = yield* makeBeatport
      kept.set("beatport", "{oops")
      expect((yield* statusOf(yield* start)).state).toBe("signed out")
    }),
  )

  it.effect("a token that is about to run out is replaced once, and the new one kept", () =>
    Effect.gen(function* () {
      const { beatport, requests, kept } = yield* signedIn
      yield* TestClock.adjust("585 seconds")
      yield* Effect.all([beatport.track("23011269"), beatport.track("23011269")], { concurrency: 2 })
      expect(requests.filter(({ url }) => url.pathname.endsWith("/token/"))).toHaveLength(1)
      expect(requests.filter(({ url }) => url.href.startsWith(TRACK)).map(bearer)).toEqual([
        "Bearer access-2",
        "Bearer access-2",
      ])
      expect([...kept.values()].join()).toContain("refresh-2")
    }),
  )

  it.effect("a token Beatport turns down early is replaced too", () =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* signedIn
      replies[`GET ${TRACK}`] = (request) =>
        bearer(request) === "Bearer access-1"
          ? { status: 401, body: `{"detail":"Authentication credentials were not provided."}` }
          : { body: recorded("track.json") }
      expect((yield* beatport.track("23011269"))?.id).toBe("23011269")
    }),
  )

  it.effect("a sign-in that has run out says so, and asks nothing more", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* signedIn
      replies[`POST ${API}/auth/o/token/`] = () => ({ status: 400, body: `{"error": "invalid_grant"}` })
      yield* TestClock.adjust("1 hour")
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogSignedOut")
      expect(yield* statusOf(beatport)).toMatchObject({ state: "expired", username: "noor" })
      const before = requests.length
      yield* Effect.flip(beatport.search("x"))
      expect(requests).toHaveLength(before)
    }),
  )

  it.effect("being offline when a token runs out isn’t the end of the sign-in", () =>
    Effect.gen(function* () {
      const { beatport, goOffline } = yield* signedIn
      yield* TestClock.adjust("1 hour")
      goOffline()
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogUnreachable")
      expect(yield* statusOf(beatport)).toMatchObject({ state: "signed in", unreachable: true })
    }),
  )
})

describe("Beatport’s catalog", () => {
  it.effect("a track by its ID", () =>
    Effect.gen(function* () {
      const { beatport } = yield* signedIn
      expect(yield* beatport.track("23011269")).toEqual({
        id: "23011269",
        title: "Greece 2000 (Max Styler Extended Rework)",
        artists: ["Three Drives"],
        remixers: ["Max Styler"],
        durationSecs: 405,
        tags: {
          title: "Greece 2000 (Max Styler Extended Rework)",
          artist: "Three Drives",
          albumArtist: null,
          album: "Greece 2000 - Max Styler Rework",
          date: "2025-11-14",
          genres: "Trance (Main Floor)",
          remixer: "Max Styler",
          label: "Armada Music",
          isrc: "NLF712505123",
          catalogNumber: "ARMAS2512",
        },
        cover: "https://geo-media.beatport.com/image_size/1400x1400/0d4a1b3c.jpg",
      })
      expect(yield* beatport.track("404404")).toBeNull()
    }),
  )

  it.effect("a genre with a sub-genre keeps both, to be mapped as one", () =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* signedIn
      const track = { ...JSON.parse(recorded("track.json")), sub_genre: { id: 3, name: "Psy-Trance" } }
      replies[`GET ${TRACK}`] = () => ({ body: JSON.stringify(track) })
      expect((yield* beatport.track("23011269"))?.tags.genres).toBe("Trance (Main Floor) › Psy-Trance")
    }),
  )

  it.effect("by ISRC, and only that ISRC", () =>
    Effect.gen(function* () {
      const { beatport, requests } = yield* signedIn
      expect((yield* beatport.byIsrc("nlf712505123")).map(({ id }) => id)).toEqual(["23011269"])
      expect(requests[0]!.url.searchParams.get("isrc")).toBe("nlf712505123")
    }),
  )

  it.effect("a search, without what can’t be read", () =>
    Effect.gen(function* () {
      const { beatport, requests } = yield* signedIn
      const found = yield* beatport.search("three drives & co")
      expect(found.map(({ title }) => title)).toEqual(["Greece 2000 (Max Styler Extended Rework)", "Midnight Circuit"])
      expect(found[1]).toMatchObject({ artists: ["Synthwave Runner", "Retro Pulse"], durationSecs: null, cover: null })
      expect(requests[0]!.url.searchParams.get("q")).toBe("three drives & co")
      expect(requests[0]!.url.searchParams.get("type")).toBe("tracks")
    }),
  )

  it.effect.each([429, 500, 403, 302])("HTTP %s means it can’t be reached, until it can", (status) =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* signedIn
      replies[`GET ${TRACK}`] = () => ({ status, headers: { location: "https://example.com/" } })
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogUnreachable")
      expect((yield* statusOf(beatport)).unreachable).toBe(true)
      yield* beatport.search("x")
      expect((yield* statusOf(beatport)).unreachable).toBe(false)
    }),
  )

  it.effect.each([
    ["/catalog/tracks/23011269/", { status: 200, body: `{"track":1}` }],
    ["/catalog/tracks/", { status: 200, body: `[]` }],
    ["/catalog/search/", { status: 200, body: `{"tracks":[{"track_name":"x"}]}` }],
    ["/catalog/search/", { status: 400, body: `{}` }],
  ] as const)("an answer Muse can’t read isn’t taken for nothing found: %s %j", ([path, reply]) =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* signedIn
      replies[`GET ${API}${path}`] = () => reply
      const ask = {
        "/catalog/tracks/23011269/": Effect.asVoid(beatport.track("23011269")),
        "/catalog/tracks/": Effect.asVoid(beatport.byIsrc("x")),
        "/catalog/search/": Effect.asVoid(beatport.search("x")),
      }[path]
      expect((yield* Effect.flip(ask))._tag).toBe("CatalogUnreachable")
    }),
  )

  it.effect("covers come from Beatport and nowhere else, and never with a token", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* signedIn
      const url = "https://geo-media.beatport.com/image_size/1400x1400/0d4a1b3c.jpg"
      replies[`GET ${url}`] = () => ({ body: "a picture" })
      expect(new TextDecoder().decode((yield* beatport.cover(url))!)).toBe("a picture")
      expect(bearer(requests[0]!)).toBeNull()
      expect(yield* beatport.cover(`${url}.gone`)).toBeNull()
      expect(yield* beatport.cover("https://geo-media.beatport.com.example.com/x.jpg")).toBeNull()
      expect(yield* beatport.cover("http://localhost/x.jpg")).toBeNull()
      expect(requests).toHaveLength(2)
    }),
  )
})

describe("Beatport’s public pages, when its API can’t be reached", () => {
  /** Signed in, with an API that answers nothing but 503. */
  const apiDown = Effect.gen(function* () {
    const server = yield* signedIn
    for (const path of ["/catalog/tracks/23011269/", "/catalog/tracks/", "/catalog/search/"]) {
      server.replies[`GET ${API}${path}`] = () => ({ status: 503 })
    }
    server.replies[`GET ${WWW}/track/-/23011269`] = () => ({
      status: 308,
      headers: { location: "/track/greece-2000/23011269" },
    })
    server.replies[`GET ${TRACK_PAGE}`] = () => ({ body: recorded("track-page.html") })
    server.replies[`GET ${WWW}/search/tracks`] = ({ url }) => ({
      body: recorded(url.searchParams.get("q") === "NLF712505123" ? "isrc-page.html" : "search-page.html"),
    })
    return server
  })

  const pageRequests = (requests: readonly Request[]) => requests.filter(({ url }) => url.origin === WWW)

  it.effect("a track’s page has the same fields as the API", () =>
    Effect.gen(function* () {
      const fromApi = yield* Effect.flatMap(signedIn, ({ beatport }) => beatport.track("23011269"))
      const { beatport, requests } = yield* apiDown
      expect(yield* beatport.track("23011269")).toEqual(fromApi)
      expect(yield* statusOf(beatport)).toMatchObject({ unreachable: false, fallback: true })
      expect(pageRequests(requests).map(({ url }) => url.pathname)).toEqual([
        "/track/-/23011269",
        "/track/greece-2000/23011269",
      ])
    }),
  )

  it.effect("so do a search and an ISRC", () =>
    Effect.gen(function* () {
      const api = yield* signedIn
      const [search, isrc] = [yield* api.beatport.search("three drives"), yield* api.beatport.byIsrc("NLF712505123")]
      const { beatport, requests } = yield* apiDown
      expect(yield* beatport.search("three drives")).toEqual(search)
      expect(yield* beatport.byIsrc("NLF712505123")).toEqual(isrc)
      expect(pageRequests(requests).map(({ url }) => url.searchParams.get("q"))).toEqual([
        "three drives",
        "NLF712505123",
      ])
    }),
  )

  it.effect("they are asked for without the sign-in", () =>
    Effect.gen(function* () {
      const { beatport, requests } = yield* apiDown
      yield* beatport.track("23011269")
      for (const { init } of pageRequests(requests)) {
        expect(new Headers(init.headers).get("authorization")).toBeNull()
        expect(new Headers(init.headers).get("cookie")).toBeNull()
      }
    }),
  )

  it.effect("a track with no page isn’t taken for one Beatport doesn’t have", () =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* apiDown
      replies[`GET ${API}/catalog/tracks/404404/`] = () => ({ status: 503 })
      replies[`GET ${WWW}/track/-/404404`] = () => ({ status: 404, body: "<html>Not found</html>" })
      expect((yield* Effect.flip(beatport.track("404404")))._tag).toBe("CatalogUnreachable")
    }),
  )

  it.effect("a search page without ISRCs isn’t taken for none with that ISRC", () =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* apiDown
      replies[`GET ${WWW}/search/tracks`] = () => ({
        body: recorded("isrc-page.html").replaceAll(/"isrc":\s*"[^"]*"/g, '"isrc":null'),
      })
      expect((yield* Effect.flip(beatport.byIsrc("NLF712505123")))._tag).toBe("CatalogUnreachable")
      replies[`GET ${WWW}/search/tracks`] = () => ({
        body: `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}}}</script>`,
      })
      expect(yield* beatport.byIsrc("NLF712505123")).toEqual([])
    }),
  )

  it.effect.each([
    ["a challenge", { status: 403, body: recorded("challenge.html") }],
    ["a page without the track", { body: recorded("search-page.html").replaceAll("23011269", "1") }],
    ["a page in another shape", { body: "<html><body>Greece 2000</body></html>" }],
    ["a redirect elsewhere", { status: 302, headers: { location: "https://example.com/track/1" } }],
  ] as const)("%s means it can’t be reached", ([, reply]) =>
    Effect.gen(function* () {
      const { beatport, replies } = yield* apiDown
      replies[`GET ${TRACK_PAGE}`] = () => reply
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogUnreachable")
      expect(yield* statusOf(beatport)).toMatchObject({ unreachable: true, fallback: false })
    }),
  )

  it.effect("once the API answers again, it is used again", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* apiDown
      yield* beatport.track("23011269")
      replies[`GET ${TRACK}`] = () => ({ body: recorded("track.json") })
      requests.length = 0
      yield* beatport.track("23011269")
      expect(pageRequests(requests)).toEqual([])
      expect(yield* statusOf(beatport)).toMatchObject({ unreachable: false, fallback: false })
    }),
  )

  it.effect("signed out, or with a sign-in that ran out, they aren’t asked either", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* apiDown
      replies[`POST ${API}/auth/o/token/`] = () => ({ status: 400, body: `{"error": "invalid_grant"}` })
      yield* TestClock.adjust("1 hour")
      expect((yield* Effect.flip(beatport.track("23011269")))._tag).toBe("CatalogSignedOut")
      yield* beatport.signOut
      expect((yield* Effect.flip(beatport.search("x")))._tag).toBe("CatalogSignedOut")
      expect(pageRequests(requests)).toEqual([])
    }),
  )
})

describe("pacing", () => {
  /** Runs `body` in the background, and lets real time pass so that what it sent is answered. */
  const inBackground = <A, E>(body: Effect.Effect<A, E>) =>
    Effect.tap(Effect.forkChild(body), () => Effect.andThen(breathe, breathe))

  const after = (millis: number) => Effect.andThen(TestClock.adjust(millis), Effect.andThen(breathe, breathe))

  const catalogRequests = (requests: readonly Request[]) =>
    requests.filter(({ url }) => url.pathname.startsWith("/v4/catalog/") || url.origin === WWW)

  it.effect("requests to the catalog are spaced out", () =>
    Effect.gen(function* () {
      const { beatport, requests } = yield* signedInPaced(PACING)
      yield* inBackground(
        Effect.all([beatport.track("23011269"), beatport.search("a"), beatport.byIsrc("b")], { concurrency: 3 }),
      )
      expect(catalogRequests(requests)).toHaveLength(1)
      yield* after(PACING.gapMillis - 1)
      expect(catalogRequests(requests)).toHaveLength(1)
      yield* after(1)
      expect(catalogRequests(requests)).toHaveLength(2)
      yield* after(PACING.gapMillis)
      expect(catalogRequests(requests)).toHaveLength(3)
    }),
  )

  it.effect("no answer at all isn’t waited for", () =>
    Effect.gen(function* () {
      const { beatport, goOffline, requests } = yield* signedInPaced(PACING)
      goOffline()
      const fiber = yield* inBackground(beatport.search("x"))
      yield* after(PACING.gapMillis)
      expect((yield* Effect.flip(Fiber.join(fiber)))._tag).toBe("CatalogUnreachable")
      expect(catalogRequests(requests).map(({ url }) => url.origin)).toEqual(["https://api.beatport.com", WWW])
    }),
  )

  it.effect("a busy Beatport is asked again when it says to", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* signedInPaced(PACING)
      let isBusy = true
      replies[`GET ${TRACK}`] = () => {
        if (!isBusy) return { body: recorded("track.json") }
        isBusy = false
        return { status: 429, headers: { "retry-after": "5" } }
      }
      const fiber = yield* inBackground(beatport.track("23011269"))
      expect(catalogRequests(requests)).toHaveLength(1)
      yield* after(4_999)
      expect(catalogRequests(requests)).toHaveLength(1)
      yield* after(1)
      expect((yield* Fiber.join(fiber))?.id).toBe("23011269")
      expect(catalogRequests(requests)).toHaveLength(2)
      expect(yield* statusOf(beatport)).toMatchObject({ unreachable: false, fallback: false })
    }),
  )

  it.effect("and otherwise a little later each time, before its pages are tried", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* signedInPaced(PACING)
      replies[`GET ${TRACK}`] = () => ({ status: 502 })
      const fiber = yield* inBackground(beatport.track("23011269"))
      const apiAsked = () => requests.filter(({ url }) => url.href.startsWith(TRACK)).length
      for (const [wait, count] of [
        [PACING.backoffMillis, 2],
        [PACING.backoffMillis * 2, 3],
        [PACING.backoffMillis * 4, 4],
      ] as const) {
        expect(apiAsked()).toBe(count - 1)
        yield* after(wait)
        expect(apiAsked()).toBe(count)
      }
      for (let turn = 0; turn < 20; turn++) yield* after(PACING.backoffMillis * 4)
      expect(apiAsked()).toBe(PACING.retries + 1)
      expect((yield* Effect.flip(Fiber.join(fiber)))._tag).toBe("CatalogUnreachable")
      // The challenge isn't asked again: it won't go away by itself.
      expect(requests.filter(({ url }) => url.origin === WWW)).toHaveLength(1)
    }),
  )

  it.effect("a wait longer than Beatport is worth isn’t made", () =>
    Effect.gen(function* () {
      const { beatport, replies, requests } = yield* signedInPaced(PACING)
      replies[`GET ${TRACK}`] = () => ({ status: 429, headers: { "retry-after": "86400" } })
      const fiber = yield* inBackground(beatport.track("23011269"))
      for (let turn = 0; turn < 5; turn++) yield* after(PACING.gapMillis)
      expect((yield* Effect.flip(Fiber.join(fiber)))._tag).toBe("CatalogUnreachable")
      expect(requests.filter(({ url }) => url.href.startsWith(TRACK))).toHaveLength(1)
    }),
  )

  it.effect("signing in isn’t held up, or sent twice", () =>
    Effect.gen(function* () {
      const { start, replies, requests } = yield* makeBeatportPaced(PACING)
      const beatport = yield* start
      yield* signIn(beatport)
      expect(requests).toHaveLength(5)
      replies[`POST ${API}/auth/login/`] = () => ({ status: 503 })
      requests.length = 0
      expect((yield* Effect.flip(signIn(beatport))).reason).toBe("unreachable")
      expect(requests.filter(({ init }) => init.method === "POST")).toHaveLength(1)
    }),
  )
})

describe("what Muse asks Beatport", () => {
  /** Everything published while `body` runs. */
  const heard = <A, E>(beatport: Beatport["Service"], body: Effect.Effect<A, E>) =>
    Effect.scoped(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(beatport.requests)
        yield* Effect.exit(body)
        return yield* PubSub.takeAll(subscription)
      }),
    )

  it.effect("each request is heard as it starts, then with what it found", () =>
    Effect.gen(function* () {
      const { beatport } = yield* signedIn
      const [asking, done] = yield* heard(beatport, beatport.track("23011269"))
      expect(asking).toMatchObject({ ask: "track", about: "23011269", state: "asking", found: null, problem: null })
      expect(done).toMatchObject({ id: asking!.id, state: "done", found: 1, problem: null })
    }),
  )

  it.effect("a request that fails is heard with why", () =>
    Effect.gen(function* () {
      const { beatport, goOffline } = yield* signedIn
      goOffline()
      const [asking, failed] = yield* heard(beatport, beatport.search("Daft Punk"))
      expect(asking).toMatchObject({ ask: "search", about: "Daft Punk", state: "asking" })
      expect(failed).toMatchObject({ id: asking!.id, state: "failed", found: null })
      expect(failed!.problem).toContain("Unable to connect")
    }),
  )

  it.effect("signing in is heard too, never with the password", () =>
    Effect.gen(function* () {
      const { start } = yield* makeBeatport
      const beatport = yield* start
      const requests = yield* heard(beatport, signIn(beatport))
      expect(requests.map(({ ask, about, state }) => [ask, about, state])).toEqual([
        ["sign in", "noor", "asking"],
        ["sign in", "noor", "done"],
      ])
      expect(JSON.stringify(requests)).not.toContain("hunter2")
    }),
  )
})
