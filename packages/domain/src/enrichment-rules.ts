import type { Source } from "@muse/contract"

/** A WIP is unreleased, so any match would be a wrong one. Nothing is known of where an Other came from. */
export const isEnriched = (source: Source): boolean => source === "Beatport" || source === "Downtify"

/** Which catalogs are being asked. One that ran out of its sign-in still counts: its tracks wait for it. */
export type Enriching = { readonly beatport: boolean; readonly spotify: boolean }

/** Spotify is asked about Downtify tracks only: they came from there (#64). */
export const isOnSpotify = (source: Source): boolean => source === "Downtify"

/** `open.spotify.com/track/<id>`, with or without a locale, or `spotify:track:<id>`. */
const TRACK_LINK =
  /^(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/|spotify:track:)([0-9A-Za-z]{22})(?:[?#/]|$)/

/** The Spotify track ID in what a downloader left in a file. spotDL keeps the track's address there. */
export const spotifyIdIn = (links: readonly string[]): string | null => {
  for (const link of links) {
    const id = TRACK_LINK.exec(link.trim())?.[1]
    if (id) return id
  }
  return null
}
