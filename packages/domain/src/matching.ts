import { Effect } from "effect"
import { basename } from "node:path"
import { type Match, MAX_CANDIDATES, type Source, type TrackTags } from "@muse/contract"

import type { CatalogRecord } from "./catalog-record.ts"
import { splitArtists } from "./filename.ts"
import type { Beatport, CatalogTrack, Spotify } from "./ports.ts"

/** Two lengths this close can be one recording's. */
export const TOLERANCE_SECS = 2

/** Below these, a search result isn't worth asking about. */
const MIN_TITLE_LIKENESS = 0.5
const MIN_ARTIST_LIKENESS = 0.3

/** What Beatport is asked about a track. */
export type Query = {
  readonly beatportId: string | null
  readonly isrc: string | null
  readonly artist: string | null
  readonly title: string | null
  readonly durationSecs: number
}

export type FoundMatch =
  | { readonly match: CatalogTrack; readonly by: NonNullable<Match["by"]> }
  | { readonly match: null; readonly candidates: readonly CatalogTrack[] }

/** Beatport names its downloads `<track id>_<title>.<ext>`. */
const beatportId = (source: Source, path: string): string | null =>
  source === "Beatport" ? (/^(\d{5,9})_/.exec(basename(path))?.[1] ?? null) : null

const isrcOf = (text: string | null): string | null => {
  const isrc = (text ?? "").replace(/[\s-]/g, "").toUpperCase()
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? isrc : null
}

/** `tags` without what a catalog says, or a match would change the question it answers. */
export const queryFor = (source: Source, path: string, tags: TrackTags, durationSecs: number): Query => ({
  beatportId: beatportId(source, path),
  isrc: isrcOf(tags.isrc),
  artist: tags.artist?.trim() || null,
  title: tags.title?.trim() || null,
  durationSecs,
})

/** Two queries with one key have one answer. The length is the recording's, so it is always the same. */
export const keyOf = ({ beatportId, isrc, artist, title }: Query): string =>
  [beatportId, isrc, artist, title].map((part) => part ?? "").join(" | ")

/** How sure each way of matching is. The user is surest. */
const CERTAINTY = { search: 1, ISRC: 2, "track ID": 3, you: 4 } as const

/** Whether what one track asked leaves room for a surer answer to this query. */
export const isSurer = (by: NonNullable<Match["by"]>, than: NonNullable<Match["by"]> | null): boolean =>
  than === null || CERTAINTY[by] > CERTAINTY[than]

/** Whether Beatport should be asked. Files of one Work share a record, and each may know something the others don't. */
export const isUnasked = (query: Query, record: CatalogRecord): boolean =>
  !record.declined &&
  !record.asked.includes(keyOf(query)) &&
  isSurer(query.beatportId ? "track ID" : query.isrc ? "ISRC" : "search", record.match?.by ?? null)

const wordsOf = (text: string): readonly string[] =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}+/gu, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")

const plain = (text: string): string => wordsOf(text).join(" ")

/** `(feat. A)`, or `feat. A` up to a mix or the end. */
const FEATURED = /[([]?\b(?:feat\.?|ft\.?|featuring)\s([^()[\]]*?)(?:[)\]]|(?=\s-\s|\s*[([]|$))/gi

/** A mix that isn't named is the original one. Featured artists belong with the artists. */
const plainTitle = (title: string): string => plain(title.replace(FEATURED, " ")).replace(/ original( mix)?$/, "")

/** Without the mix. */
const baseTitle = (title: string): string =>
  plainTitle(title.replace(/[([][^)\]]*[)\]]|\s-\s.*$/g, " ")) || plainTitle(title)

const namesIn = (artists: readonly string[]): ReadonlySet<string> =>
  new Set(
    artists
      .flatMap(splitArtists)
      .flatMap((name) => name.split(/\s+(?:&|x|vs\.?|and)\s+/i))
      .map(plain)
      .filter((name) => name !== ""),
  )

/** From 0 to 1, how much of two texts is the same words. */
const likeness = (a: string, b: string): number => {
  const [left, right] = [new Set(a.split(" ")), new Set(b.split(" "))]
  const shared = [...left].filter((word) => right.has(word)).length
  return (2 * shared) / (left.size + right.size)
}

const isSameLength = (query: Query, { durationSecs }: CatalogTrack): boolean =>
  durationSecs !== null && Math.abs(durationSecs - query.durationSecs) <= TOLERANCE_SECS

/** Some sources list the remixers and featured artists with the artists, and some don't. */
const isSameTrack = (query: Query, track: CatalogTrack): boolean => {
  if (!query.artist || !query.title || !isSameLength(query, track)) return false
  if (plainTitle(query.title) !== plainTitle(track.title)) return false
  const theirs = namesIn(track.artists)
  const others = namesIn(track.remixers)
  const mine = namesIn([query.artist])
  const featured = namesIn([...query.title.matchAll(FEATURED)].map(([, names]) => names ?? ""))
  return (
    theirs.size > 0 &&
    [...theirs].every((name) => mine.has(name) || featured.has(name)) &&
    [...mine].every((name) => theirs.has(name) || others.has(name))
  )
}

/** How close a search result is. Null when it is something else altogether. */
const closeness = (query: Query, track: CatalogTrack): number | null => {
  const [mine, theirs] = [query.title ?? "", track.title]
  const base = likeness(baseTitle(mine), baseTitle(theirs))
  const artist = likeness(plain(query.artist ?? ""), plain([...track.artists, ...track.remixers].join(" ")))
  if (query.title && base < MIN_TITLE_LIKENESS) return null
  if (query.artist && artist < MIN_ARTIST_LIKENESS) return null
  const apart = track.durationSecs === null ? Infinity : Math.abs(track.durationSecs - query.durationSecs)
  const length = apart <= TOLERANCE_SECS ? 1 : Math.max(0, 0.8 - apart / 60)
  return base + artist + length + likeness(plainTitle(mine), plainTitle(theirs)) / 2
}

/** Of one recording's releases: the album the file names, else the first. */
const bestRelease = (query: Query, album: string | null, tracks: readonly CatalogTrack[]): CatalogTrack | undefined => {
  const rank = (track: CatalogTrack) => [
    isSameLength(query, track) ? 0 : 1,
    album && plain(track.tags.album ?? "") === plain(album) ? 0 : 1,
  ]
  return tracks.toSorted((a, b) => {
    const [x, y] = [rank(a), rank(b)]
    return (
      x[0]! - y[0]! ||
      x[1]! - y[1]! ||
      (a.tags.date ?? "9").localeCompare(b.tags.date ?? "9") ||
      Number(a.id) - Number(b.id)
    )
  })[0]
}

type Catalog = Pick<Beatport["Service"], "track" | "byIsrc" | "search">

/** What Spotify is asked about a Downtify track (#64). Only what makes an exact match. */
export type SpotifyQuery = {
  readonly spotifyId: string | null
  readonly isrc: string | null
  readonly durationSecs: number
}

/** `tags` are the user's and the file's: what Spotify says mustn't change the question it answers. */
export const spotifyQueryFor = (spotifyId: string | null, tags: TrackTags, durationSecs: number): SpotifyQuery => ({
  spotifyId,
  isrc: isrcOf(tags.isrc),
  durationSecs,
})

export const spotifyKeyOf = ({ spotifyId, isrc }: SpotifyQuery): string =>
  [spotifyId, isrc].map((part) => part ?? "").join(" | ")

/**
 * Whether Spotify should be asked. Without a track ID or an ISRC there is nothing to ask. A new question as sure as
 * the one the match answered is asked too: there is no card to settle a match with, so a corrected ISRC must be.
 */
export const isSpotifyUnasked = (query: SpotifyQuery, record: CatalogRecord): boolean => {
  const by = query.spotifyId ? "track ID" : "ISRC"
  const than = record.match?.by ?? null
  return (
    (query.spotifyId !== null || query.isrc !== null) &&
    !record.asked.includes(spotifyKeyOf(query)) &&
    (than === null || by === than || isSurer(by, than))
  )
}

/** By track ID, then ISRC. Both are certain, so there is never anything to pick from. */
export const findSpotifyMatch = Effect.fnUntraced(function* (
  spotify: Pick<Spotify["Service"], "track" | "byIsrc">,
  query: SpotifyQuery,
  album: string | null,
) {
  const asQuery: Query = {
    beatportId: null,
    isrc: query.isrc,
    artist: null,
    title: null,
    durationSecs: query.durationSecs,
  }
  if (query.spotifyId) {
    const match = yield* spotify.track(query.spotifyId)
    if (match) return { match, by: "track ID" } satisfies FoundMatch
  }
  if (query.isrc) {
    const match = bestRelease(asQuery, album, yield* spotify.byIsrc(query.isrc))
    if (match) return { match, by: "ISRC" } satisfies FoundMatch
  }
  return { match: null, candidates: [] } satisfies FoundMatch
})

/** Search results can be short of fields, so each is asked for in full. */
const inFull = (catalog: Catalog, tracks: readonly CatalogTrack[]) =>
  Effect.forEach(tracks, (track) => Effect.map(catalog.track(track.id), (found) => found ?? track))

/** By track ID, then ISRC, then artist, title and length. Only a certain answer is a match. */
export const findMatch = Effect.fnUntraced(function* (catalog: Catalog, query: Query, album: string | null) {
  if (query.beatportId) {
    const match = yield* catalog.track(query.beatportId)
    if (match) return { match, by: "track ID" } satisfies FoundMatch
  }
  if (query.isrc) {
    const match = bestRelease(query, album, yield* catalog.byIsrc(query.isrc))
    if (match) return { match, by: "ISRC" } satisfies FoundMatch
  }
  if (!query.title) return { match: null, candidates: [] } satisfies FoundMatch
  const text = [splitArtists(query.artist ?? "").join(" "), query.title].join(" ").trim()
  const close = (yield* catalog.search(text))
    .flatMap((track) => {
      const score = closeness(query, track)
      return score === null ? [] : [{ track, score, isSame: isSameTrack(query, track) }]
    })
    .toSorted((a, b) => b.score - a.score)
  const same = yield* inFull(
    catalog,
    close.filter(({ isSame }) => isSame).map(({ track }) => track),
  )
  const recordings = new Set(same.map(({ id, tags }) => tags.isrc?.toUpperCase() ?? id))
  const match = recordings.size === 1 ? bestRelease(query, album, same) : undefined
  if (match) return { match, by: "search" } satisfies FoundMatch
  const candidates = close.slice(0, MAX_CANDIDATES).map(({ track }) => track)
  return { match: null, candidates: yield* inFull(catalog, candidates) } satisfies FoundMatch
})

/** What the user searched for themselves, in the catalog's own order. */
export const find = (catalog: Catalog, text: string) =>
  Effect.flatMap(catalog.search(text), (found) => inFull(catalog, found.slice(0, MAX_CANDIDATES)))
