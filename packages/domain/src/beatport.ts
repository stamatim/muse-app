import { Cause, Clock, Effect, Exit, Layer, PubSub, Redacted, Schema, Semaphore, SubscriptionRef } from "effect"
import { type BeatportRequest, type BeatportStatus, SignInFailed, SUB_GENRE, type TagEdits } from "@muse/contract"

import { Beatport, CatalogSignedOut, type CatalogTrack, CatalogUnreachable, Secrets } from "./ports.ts"

const SITE = "https://api.beatport.com"
const API = `${SITE}/v4`
/** Beatport's public site, for when its API can't be reached (#63). */
const WWW = "https://www.beatport.com"
/** Where the docs page has its code sent. It is the only kind of address Beatport accepts. */
const REDIRECT = `${API}/auth/o/post-message/`
const COVERS = /^https:\/\/geo-media\.beatport\.com\//
const SECRET = "beatport"
const TIMEOUT_MILLIS = 20_000
/** A token is replaced this long before it runs out. */
const MARGIN_MILLIS = 30_000
const MAX_COVER_BYTES = 25_000_000
const PER_PAGE = 25
/** More redirects than a page has is somewhere else. */
const MAX_HOPS = 3

/** How Muse asks Beatport's catalog, so as not to be blocked (#54, story 28). */
export type Pacing = {
  /** Between one catalog request and the next. */
  readonly gapMillis: number
  /** How many more times a request that Beatport was too busy for, or that didn't arrive, is sent. */
  readonly retries: number
  /** The wait before the first of those, doubled for each after it, unless Beatport says how long. */
  readonly backoffMillis: number
  /** Beatport asking for a longer wait than this is as good as no answer. */
  readonly maxWaitMillis: number
}

export const PACING: Pacing = { gapMillis: 500, retries: 3, backoffMillis: 1_000, maxWaitMillis: 60_000 }

/** What is kept of a sign-in. The password isn't. */
const Session = Schema.Struct({
  username: Schema.String,
  clientId: Schema.String,
  accessToken: Schema.String,
  refreshToken: Schema.String,
  expiresAt: Schema.Number,
})
type Session = typeof Session.Type

const decodeSession = Schema.decodeUnknownEffect(Schema.fromJsonString(Session))

const Token = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  expires_in: Schema.Number,
})

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema))
const Named = Schema.Struct({ name: Schema.String })

/** The parts of Beatport's track that Muse uses. */
const BeatportTrack = Schema.Struct({
  id: Schema.Union([Schema.Number, Schema.String]),
  name: Schema.String,
  mix_name: optional(Schema.String),
  artists: optional(Schema.Array(Named)),
  remixers: optional(Schema.Array(Named)),
  length_ms: optional(Schema.Number),
  isrc: optional(Schema.String),
  catalog_number: optional(Schema.String),
  publish_date: optional(Schema.String),
  genre: optional(Named),
  sub_genre: optional(Named),
  release: optional(
    Schema.Struct({
      name: optional(Schema.String),
      label: optional(Named),
      artists: optional(Schema.Array(Named)),
      image: optional(Schema.Struct({ uri: optional(Schema.String), dynamic_uri: optional(Schema.String) })),
    }),
  ),
})

const decodeTrack = Schema.decodeUnknownEffect(BeatportTrack)

const namesOf = (people: readonly { readonly name: string }[] | null | undefined): readonly string[] =>
  (people ?? []).map(({ name }) => name.trim()).filter((name) => name !== "")

const joined = (names: readonly string[]): string | null => names.join(", ") || null

/** The mix name stays in the title, as Beatport's own files have it. */
const fullTitle = (name: string, mix: string | null | undefined): string =>
  mix && !name.toLowerCase().includes(`(${mix.toLowerCase()})`) ? `${name} (${mix})` : name

/** Mapped to one of the user's as one, so a sub-genre can go elsewhere than its genre (#65). */
const genreOf = ({ genre, sub_genre }: typeof BeatportTrack.Type): string | null => {
  const names = [genre?.name.trim(), sub_genre?.name.trim()].filter((name) => !!name)
  return names.join(SUB_GENRE) || null
}

const toTrack = (track: typeof BeatportTrack.Type): CatalogTrack => {
  const { release } = track
  const artists = namesOf(track.artists)
  const remixers = namesOf(track.remixers)
  const title = fullTitle(track.name.trim(), track.mix_name?.trim())
  const date = /^\d{4}-\d\d-\d\d/.exec(track.publish_date ?? "")?.[0] ?? null
  const tags: TagEdits = {
    title,
    artist: joined(artists),
    albumArtist: joined(namesOf(release?.artists)),
    album: release?.name ?? null,
    date,
    genres: genreOf(track),
    remixer: joined(remixers),
    label: release?.label?.name ?? null,
    isrc: track.isrc ?? null,
    catalogNumber: track.catalog_number ?? null,
  }
  // A track's own image is its waveform. The cover is the release's.
  const cover = release?.image?.dynamic_uri?.replace("{w}", "1400").replace("{h}", "1400") ?? release?.image?.uri
  return {
    id: String(track.id),
    title,
    artists,
    remixers,
    durationSecs: track.length_ms ? track.length_ms / 1000 : null,
    tags,
    cover: cover && COVERS.test(cover) ? cover : null,
  }
}

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

/** Milliseconds from `now`, from a Retry-After header in seconds or as a date. */
const retryAfterOf = (header: string | null, now: number): number | null => {
  if (!header) return null
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000
  const at = Date.parse(header)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

/** A page's data, as the site's Next.js pages carry it. */
const NEXT_DATA = /<script\b[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/**
 * Everything on a page that looks like one of the API's tracks, in order. The site gets its tracks from the
 * API, so they have its fields. A release has a name and artists too, but no mix or length.
 */
const trackObjectsIn = (value: unknown, found: Record<string, unknown>[] = []): Record<string, unknown>[] => {
  if (Array.isArray(value)) {
    for (const item of value) trackObjectsIn(item, found)
  } else if (isObject(value)) {
    if ("id" in value && "name" in value && ("mix_name" in value || "length_ms" in value)) found.push(value)
    else for (const item of Object.values(value)) trackObjectsIn(item, found)
  }
  return found
}

/** The first of each track, as a page can show one twice. */
const uniqueTracks = (tracks: readonly Record<string, unknown>[]) => {
  const seen = new Set<string>()
  return tracks.filter(({ id }) => !seen.has(String(id)) && seen.add(String(id)))
}

/** Why a request failed, in Beatport's own terms. */
const problemOf = (cause: Cause.Cause<unknown>): string => {
  if (Cause.hasInterruptsOnly(cause)) return "stopped"
  const error = Cause.squash(cause)
  if (error instanceof CatalogUnreachable) return error.cause
  if (error instanceof CatalogSignedOut) return "signed out"
  if (error instanceof SignInFailed) return error.reason
  return messageOf(error)
}

/**
 * Beatport's API. It has no sign-in for other apps, so Muse signs in as its docs page does, with
 * the user's own login (#54).
 */
export const beatportLayer = (
  fetch: (url: string, init: RequestInit) => Promise<Response> = globalThis.fetch,
  pacing: Pacing = PACING,
) =>
  Layer.effect(
    Beatport,
    Effect.gen(function* () {
      const secrets = yield* Secrets
      const oneRefresh = yield* Semaphore.make(1)
      const oneTurn = yield* Semaphore.make(1)
      /** When the catalog may next be asked something. */
      let nextTurn = 0
      const requests = yield* PubSub.unbounded<BeatportRequest>()

      /** Publishes `effect` as it starts and as it ends. */
      const told =
        <A>(ask: BeatportRequest["ask"], about: string, count: (value: A) => number | null) =>
        <E, R>(effect: Effect.Effect<A, E, R>) =>
          Effect.suspend(() => {
            const asking: BeatportRequest = {
              id: crypto.randomUUID(),
              ask,
              about,
              state: "asking",
              found: null,
              problem: null,
            }
            return PubSub.publish(requests, asking).pipe(
              Effect.andThen(effect),
              Effect.onExit((exit) =>
                PubSub.publish<BeatportRequest>(
                  requests,
                  Exit.isSuccess(exit)
                    ? { ...asking, state: "done", found: count(exit.value) }
                    : { ...asking, state: "failed", problem: problemOf(exit.cause) },
                ),
              ),
            )
          })

      const kept = yield* secrets.get(SECRET).pipe(
        Effect.flatMap((text) => (text === null ? Effect.succeed(null) : decodeSession(text))),
        Effect.tapError((error) => Effect.logWarning("Beatport sign-in", error._tag)),
        Effect.catch(() => Effect.succeed(null)),
      )
      let session: Session | null = kept
      const status = yield* SubscriptionRef.make<BeatportStatus>({
        state: kept ? "signed in" : "signed out",
        username: kept?.username ?? null,
        unreachable: false,
        fallback: false,
      })
      const update = (change: Partial<BeatportStatus>) =>
        Effect.flatMap(SubscriptionRef.get(status), (now) => {
          const next = { ...now, ...change }
          return Bun.deepEquals(now, next) ? Effect.void : SubscriptionRef.set(status, next)
        })

      /** Waits for the catalog's turn: requests to it are spaced out. */
      const turn = oneTurn.withPermits(1)(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          if (nextTurn > now) yield* Effect.sleep(nextTurn - now)
          nextTurn = Math.max(now, nextTurn) + pacing.gapMillis
        }),
      )

      /** Redirects are never followed: each is looked at first, so no cookie or token goes anywhere else. */
      const sendOnce = (url: string, init: RequestInit) =>
        Effect.tryPromise({
          try: (signal) =>
            fetch(url, {
              ...init,
              redirect: "manual",
              signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MILLIS)]),
            }),
          catch: (cause) => new CatalogUnreachable({ cause: messageOf(cause) }),
        })

      /**
       * One request, sent again later while Beatport says it is too busy for it. Only one that changes nothing
       * is: a sign-in sent twice could count as two. One that gets no answer at all isn't: a connection that is
       * down is down for longer than that, and Enrichment tries again by itself. `paced` ones wait for the
       * catalog's turn.
       */
      const send = (url: string, init: RequestInit = {}, { paced = false } = {}) =>
        Effect.gen(function* () {
          const retries = (init.method ?? "GET") === "GET" ? pacing.retries : 0
          for (let attempt = 0; ; attempt++) {
            if (paced) yield* turn
            const answer = yield* sendOnce(url, init).pipe(Effect.catchTag("CatalogUnreachable", Effect.succeed))
            if (answer instanceof Response && answer.status !== 429 && answer.status < 500) return answer
            const failure =
              answer instanceof Response ? new CatalogUnreachable({ cause: `HTTP ${answer.status}` }) : answer
            if (attempt >= retries || !(answer instanceof Response)) return yield* failure
            const asked =
              answer instanceof Response
                ? retryAfterOf(answer.headers.get("retry-after"), yield* Clock.currentTimeMillis)
                : null
            const wait = Math.max(asked ?? 0, pacing.backoffMillis * 2 ** attempt)
            if (wait > pacing.maxWaitMillis) return yield* failure
            yield* Effect.sleep(wait)
          }
        })

      const read = <A>(body: () => Promise<A>) =>
        Effect.tryPromise({ try: body, catch: (cause) => new CatalogUnreachable({ cause: messageOf(cause) }) })

      const textOf = (url: string) => Effect.flatMap(send(url), (response) => read(() => response.text()))

      /** The docs page's own client ID. It can change, so it is read when signing in. */
      const findClientId = Effect.gen(function* () {
        const page = yield* textOf(`${API}/docs/`)
        for (const [, path] of page.matchAll(/<script[^>]+src="(\/static\/btprt\/[^"]+\.js)"/g)) {
          const id = /API_CLIENT_ID:\s*['"]([^'"]+)['"]/.exec(yield* textOf(SITE + path))?.[1]
          if (id) return id
        }
        return yield* notUnderstood
      })

      const notUnderstood = new SignInFailed({ reason: "not understood" })

      const askToken = (form: Record<string, string>) =>
        send(`${API}/auth/o/token/`, { method: "POST", body: new URLSearchParams(form) })

      const toSession = Effect.fnUntraced(function* (response: Response, from: Pick<Session, "username" | "clientId">) {
        const token = yield* read(() => response.json()).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Token)))
        return {
          ...from,
          accessToken: token.access_token,
          refreshToken: token.refresh_token,
          expiresAt: (yield* Clock.currentTimeMillis) + token.expires_in * 1000,
        } satisfies Session
      })

      const keep = (next: Session | null) => secrets.set(SECRET, next && JSON.stringify(next))

      const signIn = Effect.fnUntraced(
        function* (username: string, password: Redacted.Redacted) {
          const clientId = yield* findClientId
          const login = yield* send(`${API}/auth/login/`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ username, password: Redacted.value(password) }),
          })
          if ([400, 401, 403].includes(login.status)) return yield* new SignInFailed({ reason: "wrong login" })
          if (!login.ok) return yield* notUnderstood
          const cookie = login.headers
            .getSetCookie()
            .map((line) => line.split(";")[0])
            .join("; ")
          const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT })
          const authorize = yield* send(`${API}/auth/o/authorize/?${query}`, { headers: { cookie } })
          const target = URL.parse(authorize.headers.get("location") ?? "", `${API}/`)
          const code = target?.searchParams.get("code")
          if (!code) return yield* notUnderstood
          const answer = yield* askToken({
            grant_type: "authorization_code",
            code,
            client_id: clientId,
            redirect_uri: REDIRECT,
          })
          if (!answer.ok) return yield* notUnderstood
          const next = yield* toSession(answer, { username, clientId })
          yield* oneRefresh.withPermits(1)(
            Effect.uninterruptible(
              keep(next).pipe(
                Effect.andThen(Effect.sync(() => (session = next))),
                Effect.andThen(update({ state: "signed in", username, unreachable: false, fallback: false })),
              ),
            ),
          )
        },
        Effect.catchTag("CatalogUnreachable", () => Effect.fail(new SignInFailed({ reason: "unreachable" }))),
        Effect.catchTag("SchemaError", () => Effect.fail(new SignInFailed({ reason: "not understood" }))),
        Effect.catchTag("SecretsFailed", (error) =>
          Effect.andThen(
            Effect.logWarning("Beatport sign-in", error),
            Effect.fail(new SignInFailed({ reason: "not kept" })),
          ),
        ),
      )

      const signOut = oneRefresh.withPermits(1)(
        Effect.uninterruptible(
          keep(null).pipe(
            Effect.mapError(() => new SignInFailed({ reason: "not kept" })),
            Effect.andThen(Effect.sync(() => (session = null))),
            Effect.andThen(update({ state: "signed out", username: null, unreachable: false, fallback: false })),
          ),
        ),
      )

      /** A session that should work now. `refused` is an access token Beatport has just turned down. */
      const fresh = (refused: string | null = null) =>
        oneRefresh.withPermits(1)(
          Effect.uninterruptible(
            Effect.gen(function* () {
              const now = session
              if (!now || (yield* SubscriptionRef.get(status)).state !== "signed in") {
                return yield* new CatalogSignedOut()
              }
              const isFresh = now.expiresAt - MARGIN_MILLIS > (yield* Clock.currentTimeMillis)
              if (isFresh && now.accessToken !== refused) return now
              const answer = yield* askToken({
                grant_type: "refresh_token",
                refresh_token: now.refreshToken,
                client_id: now.clientId,
              })
              if (!answer.ok) {
                yield* update({ state: "expired" })
                return yield* new CatalogSignedOut()
              }
              const next = yield* toSession(answer, now).pipe(
                Effect.catchTag("SchemaError", () => new CatalogUnreachable({ cause: "an unknown kind of token" })),
              )
              session = next
              // It works for now, whether or not it can be kept.
              yield* keep(next).pipe(Effect.catch((error) => Effect.logWarning("Beatport sign-in", error)))
              return next
            }),
          ),
        )

      const ask = (url: string, { accessToken }: Session) =>
        send(url, { headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" } }, { paced: true })

      /** Null when Beatport has no such thing. */
      const get = Effect.fnUntraced(
        function* (path: string, query: Record<string, string> = {}) {
          const url = `${API}${path}?${new URLSearchParams(query)}`
          const before = yield* fresh()
          let response = yield* ask(url, before)
          if (response.status === 401) {
            const after = yield* fresh(before.accessToken)
            response = yield* ask(url, after)
            if (response.status === 401) {
              // Unless the user has signed in or out since.
              if (session === after) yield* update({ state: "expired" })
              return yield* new CatalogSignedOut()
            }
          }
          if (response.status === 404 || response.status === 400) return null
          if (!response.ok) return yield* new CatalogUnreachable({ cause: `HTTP ${response.status}` })
          const found: unknown = yield* read(() => response.json())
          return found
        },
        Effect.tapErrorTag("CatalogUnreachable", (error) => Effect.logWarning("Beatport", error)),
      )

      const strange = new CatalogUnreachable({ cause: "an answer Muse can’t read" })
      const strangePage = new CatalogUnreachable({ cause: "a page Muse can’t read" })

      /**
       * A public page's data, without a sign-in. A page that isn't what Muse knows, such as the challenge the
       * site sends a client it doesn't trust, is no answer. So is a missing one: the site's addresses aren't the
       * API's, and taken for "not found", a track would never be asked about again.
       */
      const page = Effect.fnUntraced(
        function* (path: string, query: Record<string, string> = {}) {
          const search = new URLSearchParams(query).toString()
          let url = `${WWW}${path}${search ? `?${search}` : ""}`
          for (let hop = 0; hop <= MAX_HOPS; hop++) {
            const response = yield* send(url, { headers: { accept: "text/html" } }, { paced: true })
            if (response.status >= 300 && response.status < 400) {
              const next = URL.parse(response.headers.get("location") ?? "", url)
              if (next?.origin !== WWW) return yield* strangePage
              url = next.href
              continue
            }
            if (!response.ok) return yield* new CatalogUnreachable({ cause: `HTTP ${response.status}` })
            const data = NEXT_DATA.exec(yield* read(() => response.text()))?.[1]
            if (!data) return yield* strangePage
            return yield* Effect.try({ try: (): unknown => JSON.parse(data), catch: () => strangePage })
          }
          return yield* strangePage
        },
        Effect.tapErrorTag("CatalogUnreachable", (error) => Effect.logWarning("Beatport’s pages", error)),
      )

      /** Beatport's search page, which has the API's fields for each track. */
      const searchPage = (text: string) =>
        page("/search/tracks", { q: text, per_page: String(PER_PAGE) }).pipe(
          Effect.flatMap((found) => tracksIn(uniqueTracks(trackObjectsIn(found)).slice(0, PER_PAGE))),
        )

      /**
       * Asks the API, and its public pages when the API can't be reached (#63). Signed out, nothing is asked:
       * the pages only stand in for an account that works.
       */
      const orPages = <A>(
        api: Effect.Effect<A, CatalogUnreachable | CatalogSignedOut>,
        pages: Effect.Effect<A, CatalogUnreachable>,
      ): Effect.Effect<A, CatalogUnreachable | CatalogSignedOut> =>
        api.pipe(
          Effect.tap(() => update({ unreachable: false, fallback: false })),
          Effect.catchTag("CatalogUnreachable", () =>
            pages.pipe(
              Effect.tap(() => update({ unreachable: false, fallback: true })),
              Effect.tapErrorTag("CatalogUnreachable", () => update({ unreachable: true, fallback: false })),
            ),
          ),
        )

      /**
       * One that Muse can't read is left out. When there is nothing it can read, that is no answer: taken for
       * "not found", it would never be asked again.
       */
      const tracksIn = Effect.fnUntraced(function* (list: unknown) {
        if (!Array.isArray(list)) return yield* strange
        const found = yield* Effect.forEach(list, (item) =>
          decodeTrack(item).pipe(
            Effect.map((track) => [toTrack(track)]),
            Effect.tapError((error) => Effect.logWarning("A Beatport track", error)),
            Effect.catch(() => Effect.succeed([])),
          ),
        )
        if (list.length > 0 && found.flat().length === 0) return yield* strange
        return found.flat()
      })

      const fieldOf = (value: unknown, field: string): unknown =>
        value !== null && typeof value === "object" ? (value as Record<string, unknown>)[field] : undefined

      const tracks = (found: readonly CatalogTrack[]) => found.length

      return {
        status,
        requests,
        signIn: (username, password) => signIn(username, password).pipe(told("sign in", username, () => null)),
        signOut,
        track: (id) =>
          orPages(
            get(`/catalog/tracks/${encodeURIComponent(id)}/`).pipe(
              Effect.flatMap((found) => tracksIn(found === null ? [] : [found])),
            ),
            // The site's address has a name in it, but any will do: it sends the right one.
            page(`/track/-/${encodeURIComponent(id)}`).pipe(
              Effect.flatMap((found) => {
                const mine = trackObjectsIn(found).filter((track) => String(track.id) === id)
                return mine.length === 0 ? Effect.fail(strangePage) : tracksIn(mine.slice(0, 1))
              }),
            ),
          ).pipe(
            Effect.map(([track]) => track ?? null),
            told("track", id, (track) => (track ? 1 : 0)),
          ),
        byIsrc: (isrc) =>
          orPages(
            get("/catalog/tracks/", { isrc, per_page: String(PER_PAGE) }).pipe(
              Effect.flatMap((found) => tracksIn(found === null ? [] : fieldOf(found, "results"))),
            ),
            // The site has no lookup by ISRC, but its search finds one.
            searchPage(isrc).pipe(
              // Without them, nothing found would be taken for "Beatport has no such ISRC".
              Effect.filterOrFail(
                (found) => found.length === 0 || found.some(({ tags }) => tags.isrc),
                () => strangePage,
              ),
            ),
          ).pipe(
            // In case the filter is ever ignored: these are trusted without asking.
            Effect.map((found) => found.filter(({ tags }) => tags.isrc?.toUpperCase() === isrc.toUpperCase())),
            told("isrc", isrc, tracks),
          ),
        search: (text) =>
          orPages(
            get("/catalog/search/", { q: text, type: "tracks", per_page: String(PER_PAGE) }).pipe(
              Effect.flatMap((found) => tracksIn(fieldOf(found, "tracks"))),
            ),
            searchPage(text),
          ).pipe(told("search", text, tracks)),
        cover: (url) =>
          Effect.gen(function* () {
            if (!COVERS.test(url)) return null
            const response = yield* send(url, {}, { paced: true })
            if (!response.ok) return null
            const bytes = new Uint8Array(yield* read(() => response.arrayBuffer()))
            return bytes.byteLength > MAX_COVER_BYTES ? null : bytes
          }).pipe(
            Effect.tapErrorTag("CatalogUnreachable", () => update({ unreachable: true })),
            told("cover", "", (bytes) => (bytes ? 1 : 0)),
          ),
      }
    }),
  )

export const BeatportLive = beatportLayer()
