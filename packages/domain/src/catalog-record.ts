import { Schema } from "effect"
import { type Match, type MatchCandidate, type SpotifyMatch, TagEdits } from "@muse/contract"

import { cleanValue, isDate } from "./origins.ts"
import type { CatalogTrack } from "./ports.ts"

const Text = Schema.NullOr(Schema.String)

const Recorded = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  artist: Schema.String,
  durationSecs: Schema.NullOr(Schema.Number),
  tags: TagEdits,
  /** Where the catalog's cover is. */
  cover: Text,
})
export type RecordedTrack = typeof Recorded.Type

/** What `.muse/works` keeps of what Beatport said about a Work. */
export const CatalogRecord = Schema.Struct({
  /** The questions Beatport has answered, so the same question isn't asked twice. */
  asked: Schema.Array(Schema.String),
  match: Schema.NullOr(
    Schema.Struct({ ...Recorded.fields, by: Schema.Literals(["track ID", "ISRC", "search", "you"]) }),
  ),
  /** For the user to pick from. */
  candidates: Schema.Array(Recorded),
  /** The user said that none of them is this track. */
  declined: Schema.Boolean,
  /** The match's cover once it has been seen. Null for a picture that can't be a cover. */
  cover: Schema.NullOr(Schema.Struct({ url: Schema.String, side: Schema.NullOr(Schema.Number) })),
})
export type CatalogRecord = typeof CatalogRecord.Type

export const NO_RECORD: CatalogRecord = { asked: [], match: null, candidates: [], declined: false, cover: null }

/** An edit asks a new question. Past these, the oldest are forgotten. */
const MAX_ASKED = 20

export const withAsked = (asked: readonly string[], key: string): readonly string[] =>
  [...asked.filter((other) => other !== key), key].slice(-MAX_ASKED)

/** Only what a file can hold. */
export const recordedTrack = ({ id, title, artists, durationSecs, tags, cover }: CatalogTrack): RecordedTrack => ({
  id,
  title,
  artist: artists.join(", "),
  durationSecs,
  tags: Object.fromEntries(
    Object.entries(tags).flatMap(([field, value]) => {
      const clean = cleanValue(value)
      return clean && (field !== "date" || isDate(clean)) ? [[field, clean]] : []
    }),
  ),
  cover,
})

const toCandidate = ({ id, title, artist, durationSecs, tags }: RecordedTrack): MatchCandidate => ({
  id,
  title,
  artist,
  durationSecs,
  label: tags.label ?? null,
  date: tags.date ?? null,
})

/** What Spotify has, as the inspector shows it. Null before anything is known. */
export const toSpotifyMatch = (record: CatalogRecord | null, isWaiting: boolean): SpotifyMatch | null => {
  if (!record && !isWaiting) return null
  const match = record?.match ?? null
  const by = match?.by === "track ID" || match?.by === "ISRC" ? match.by : null
  return { state: match ? "matched" : isWaiting ? "waiting" : "none", track: match && toCandidate(match), by }
}

/** As a card shows it. Null before anything is known. */
export const toMatch = (record: CatalogRecord | null, isWaiting: boolean): Match | null => {
  if (!record && !isWaiting) return null
  const { match, candidates, declined } = record ?? NO_RECORD
  const isAsking = candidates.length > 0
  return {
    state: isAsking ? "pick" : match ? "matched" : declined ? "declined" : isWaiting ? "waiting" : "none",
    track: match && toCandidate(match),
    by: match && match.by,
    candidates: candidates.map(toCandidate),
  }
}
