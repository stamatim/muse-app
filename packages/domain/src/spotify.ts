import { Clock, Effect, Layer, Redacted, Schema, Semaphore, SubscriptionRef } from "effect"
import { SignInFailed, type SpotifyStatus, type TagEdits } from "@muse/contract"

import { type Pacing, PACING } from "./beatport.ts"
import { CatalogSignedOut, type CatalogTrack, CatalogUnreachable, Secrets, Spotify } from "./ports.ts"

const ACCOUNTS = "https://accounts.spotify.com/api/token"
const API = "https://api.spotify.com/v1"
const SECRET = "spotify"
const TIMEOUT_MILLIS = 20_000
/** A token is replaced this long before it runs out. */
const MARGIN_MILLIS = 30_000
/** The most a search returns to an app in Development Mode. */
const PER_PAGE = 10

/** Spotify's track IDs are 22 characters of base 62. */
const TRACK_ID = /^[0-9A-Za-z]{22}$/

/** What is kept of a connection: the app's own credentials. A token lasts an hour, so it is not. */
const App = Schema.Struct({ clientId: Schema.String, secret: Schema.String })
type App = typeof App.Type

const decodeApp = Schema.decodeUnknownEffect(Schema.fromJsonString(App))

const Token = Schema.Struct({ access_token: Schema.String, expires_in: Schema.Number })

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema))
const Named = Schema.Struct({ name: Schema.String })

/** The parts of Spotify's track that Muse uses. */
const SpotifyTrack = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  artists: optional(Schema.Array(Named)),
  duration_ms: optional(Schema.Number),
  external_ids: optional(Schema.Struct({ isrc: optional(Schema.String) })),
  album: optional(
    Schema.Struct({
      name: optional(Schema.String),
      release_date: optional(Schema.String),
      artists: optional(Schema.Array(Named)),
      /** Only for an app with extended access, since February 2026. */
      label: optional(Schema.String),
      images: optional(Schema.Array(Schema.Struct({ url: Schema.String, width: optional(Schema.Number) }))),
    }),
  ),
})

const decodeTrack = Schema.decodeUnknownEffect(SpotifyTrack)

const namesOf = (people: readonly { readonly name: string }[] | null | undefined): readonly string[] =>
  (people ?? []).map(({ name }) => name.trim()).filter((name) => name !== "")

const joined = (names: readonly string[]): string | null => names.join(", ") || null

/** Spotify writes `Oxbow - Extended Mix` where Beatport and the filename pattern have `Oxbow (Extended Mix)`. */
const MIX = /^(.+?)\s+-\s+([^-()]*\b(?:mix|remix|edit|version|dub|rework|vip|remaster(?:ed)?|bootleg|flip)\b[^-()]*)$/i

const titleOf = (name: string): string => {
  const [, base, mix] = MIX.exec(name) ?? []
  return base && mix ? `${base} (${mix})` : name
}

const isrcOf = (text: string | null | undefined): string | null => text?.replace(/[\s-]/g, "").toUpperCase() || null

const toTrack = (track: typeof SpotifyTrack.Type): CatalogTrack => {
  const { album } = track
  const artists = namesOf(track.artists)
  const title = titleOf(track.name.trim())
  const tags: TagEdits = {
    title,
    artist: joined(artists),
    albumArtist: joined(namesOf(album?.artists)),
    album: album?.name ?? null,
    date: album?.release_date ?? null,
    isrc: isrcOf(track.external_ids?.isrc),
    label: album?.label ?? null,
  }
  const cover = album?.images?.toSorted((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null
  return {
    id: track.id,
    title,
    artists,
    remixers: [],
    durationSecs: track.duration_ms ? track.duration_ms / 1000 : null,
    tags,
    cover,
  }
}

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

const retryAfterOf = (header: string | null): number | null =>
  header && /^\d+$/.test(header.trim()) ? Number(header.trim()) * 1000 : null

/**
 * Spotify's Web API, with the Client Credentials flow: the user makes a Spotify app of their own and gives Muse
 * its client ID and secret (#64). That reaches the catalog, but nobody's account.
 */
export const spotifyLayer = (
  fetch: (url: string, init: RequestInit) => Promise<Response> = globalThis.fetch,
  pacing: Pacing = PACING,
) =>
  Layer.effect(
    Spotify,
    Effect.gen(function* () {
      const secrets = yield* Secrets
      const oneToken = yield* Semaphore.make(1)
      const oneTurn = yield* Semaphore.make(1)
      let nextTurn = 0

      const kept = yield* secrets.get(SECRET).pipe(
        Effect.flatMap((text) => (text === null ? Effect.succeed(null) : decodeApp(text))),
        Effect.tapError((error) => Effect.logWarning("Spotify app", error._tag)),
        Effect.catch(() => Effect.succeed(null)),
      )
      let app: App | null = kept
      let token: { readonly value: string; readonly expiresAt: number } | null = null
      const status = yield* SubscriptionRef.make<SpotifyStatus>({
        state: kept ? "connected" : "not connected",
        clientId: kept?.clientId ?? null,
        unreachable: false,
      })
      const update = (change: Partial<SpotifyStatus>) =>
        Effect.flatMap(SubscriptionRef.get(status), (now) => {
          const next = { ...now, ...change }
          return Bun.deepEquals(now, next) ? Effect.void : SubscriptionRef.set(status, next)
        })

      const turn = oneTurn.withPermits(1)(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          if (nextTurn > now) yield* Effect.sleep(nextTurn - now)
          nextTurn = Math.max(now, nextTurn) + pacing.gapMillis
        }),
      )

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

      /** Sent again while Spotify says it is too busy, as Beatport's are. One that gets no answer isn't. */
      const send = (url: string, init: RequestInit = {}) =>
        Effect.gen(function* () {
          for (let attempt = 0; ; attempt++) {
            yield* turn
            const answer = yield* sendOnce(url, init)
            if (answer.status !== 429 && answer.status < 500) return answer
            const failure = new CatalogUnreachable({ cause: `HTTP ${answer.status}` })
            if (attempt >= pacing.retries) return yield* failure
            const wait = Math.max(
              retryAfterOf(answer.headers.get("retry-after")) ?? 0,
              pacing.backoffMillis * 2 ** attempt,
            )
            if (wait > pacing.maxWaitMillis) return yield* failure
            yield* Effect.sleep(wait)
          }
        })

      const read = <A>(body: () => Promise<A>) =>
        Effect.tryPromise({ try: body, catch: (cause) => new CatalogUnreachable({ cause: messageOf(cause) }) })

      /** Null when Spotify turns the app down. */
      const askToken = Effect.fnUntraced(function* ({ clientId, secret }: App) {
        const answer = yield* send(ACCOUNTS, {
          method: "POST",
          headers: {
            authorization: `Basic ${btoa(`${clientId}:${secret}`)}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: "grant_type=client_credentials",
        })
        if (answer.status === 400 || answer.status === 401) return null
        if (!answer.ok) return yield* new CatalogUnreachable({ cause: `HTTP ${answer.status}` })
        const found = yield* read(() => answer.json()).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Token)),
          Effect.catchTag("SchemaError", () => new CatalogUnreachable({ cause: "an unknown kind of token" })),
        )
        return { value: found.access_token, expiresAt: (yield* Clock.currentTimeMillis) + found.expires_in * 1000 }
      })

      const keep = (next: App | null) => secrets.set(SECRET, next && JSON.stringify(next))

      const connect = Effect.fnUntraced(
        function* (clientId: string, secret: Redacted.Redacted) {
          const next = { clientId, secret: Redacted.value(secret) }
          const fresh = yield* askToken(next)
          if (!fresh) return yield* new SignInFailed({ reason: "wrong login" })
          yield* oneToken.withPermits(1)(
            Effect.uninterruptible(
              keep(next).pipe(
                Effect.andThen(
                  Effect.sync(() => {
                    app = next
                    token = fresh
                  }),
                ),
                Effect.andThen(update({ state: "connected", clientId, unreachable: false })),
              ),
            ),
          )
        },
        Effect.catchTag("CatalogUnreachable", () => Effect.fail(new SignInFailed({ reason: "unreachable" }))),
        Effect.catchTag("SecretsFailed", (error) =>
          Effect.andThen(
            Effect.logWarning("Spotify app", error),
            Effect.fail(new SignInFailed({ reason: "not kept" })),
          ),
        ),
      )

      const disconnect = oneToken.withPermits(1)(
        Effect.uninterruptible(
          keep(null).pipe(
            Effect.mapError(() => new SignInFailed({ reason: "not kept" })),
            Effect.andThen(
              Effect.sync(() => {
                app = null
                token = null
              }),
            ),
            Effect.andThen(update({ state: "not connected", clientId: null, unreachable: false })),
          ),
        ),
      )

      /** A token that should work now. `refused` is one Spotify has just turned down. */
      const fresh = (refused: string | null = null) =>
        oneToken.withPermits(1)(
          Effect.uninterruptible(
            Effect.gen(function* () {
              const now = app
              if (!now || (yield* SubscriptionRef.get(status)).state !== "connected") {
                return yield* new CatalogSignedOut()
              }
              const isFresh = token && token.expiresAt - MARGIN_MILLIS > (yield* Clock.currentTimeMillis)
              if (token && isFresh && token.value !== refused) return token.value
              const next = yield* askToken(now)
              if (!next) {
                yield* update({ state: "refused" })
                return yield* new CatalogSignedOut()
              }
              token = next
              return next.value
            }),
          ),
        )

      const ask = (url: string, value: string) =>
        send(url, { headers: { authorization: `Bearer ${value}`, accept: "application/json" } })

      /** Null when Spotify has no such thing. */
      const get = Effect.fnUntraced(
        function* (path: string, query: Record<string, string> = {}) {
          const search = new URLSearchParams(query).toString()
          const url = `${API}${path}${search ? `?${search}` : ""}`
          const before = yield* fresh()
          let response = yield* ask(url, before)
          if (response.status === 401) response = yield* ask(url, yield* fresh(before))
          if (response.status === 401) return yield* new CatalogSignedOut()
          if (response.status === 404 || response.status === 400) return null
          if (!response.ok) return yield* new CatalogUnreachable({ cause: `HTTP ${response.status}` })
          const found: unknown = yield* read(() => response.json())
          return found
        },
        Effect.tap(() => update({ unreachable: false })),
        Effect.tapErrorTag("CatalogUnreachable", (error) =>
          Effect.andThen(Effect.logWarning("Spotify", error), update({ unreachable: true })),
        ),
      )

      const strange = new CatalogUnreachable({ cause: "an answer Muse can’t read" })

      /** One that Muse can't read is left out. When nothing can be, that is no answer rather than "not found". */
      const tracksIn = Effect.fnUntraced(function* (list: unknown) {
        if (!Array.isArray(list)) return yield* strange
        const found = yield* Effect.forEach(list, (item) =>
          decodeTrack(item).pipe(
            Effect.map((track) => [toTrack(track)]),
            Effect.tapError((error) => Effect.logWarning("A Spotify track", error)),
            Effect.catch(() => Effect.succeed([])),
          ),
        )
        if (list.length > 0 && found.flat().length === 0) return yield* strange
        return found.flat()
      })

      const fieldOf = (value: unknown, field: string): unknown =>
        value !== null && typeof value === "object" ? (value as Record<string, unknown>)[field] : undefined

      return {
        status,
        connect: (clientId, secret) => connect(clientId.trim(), secret),
        disconnect,
        track: (id) =>
          TRACK_ID.test(id)
            ? get(`/tracks/${id}`).pipe(
                Effect.flatMap((found) => tracksIn(found === null ? [] : [found])),
                Effect.map(([track]) => track ?? null),
              )
            : Effect.succeed(null),
        byIsrc: (isrc) =>
          get("/search", { q: `isrc:${isrc}`, type: "track", limit: String(PER_PAGE) }).pipe(
            Effect.flatMap((found) => tracksIn(found === null ? [] : fieldOf(fieldOf(found, "tracks"), "items"))),
            // A search can find more than it was asked for. Only these are trusted without asking.
            Effect.map((found) => found.filter(({ tags }) => tags.isrc === isrcOf(isrc))),
          ),
      }
    }),
  )

export const SpotifyLive = spotifyLayer()
