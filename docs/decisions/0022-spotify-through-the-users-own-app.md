# ADR-0022: Spotify through the user's own app, before Beatport

Status: **Accepted**

## Decision

Downtify tracks are enriched from Spotify before Beatport (#64). Muse reaches Spotify's Web API with the Client Credentials flow, through a Spotify app the user creates and connects in Muse with its client ID and secret. Muse keeps those in the Keychain, and each hour's token only in memory.

A track is matched by the Spotify track ID that spotDL, which Downtify runs, leaves in the file as where the audio came from, and else by ISRC. Nothing less certain is asked, so Spotify never makes a Pick a match card. What Spotify says is kept under `spotify` in the Work's file, beside `beatport`, and its values come after Beatport's and before the file's.

## Context

Spotify has no catalog access without an app, and a user's own app in Development Mode is enough for a private tool. Since February 2026 such an app gets no label for an album, so Spotify fills Title, Artist, Album Artist, Album, Date and ISRC, but not Label. A Downtify file usually has the label spotDL wrote as its publisher.

Beatport is asked after Spotify with Spotify's values in the question, so a Spotify track ID becomes an exact match by ISRC on Beatport instead of a search.

## Consequences

- The native module reads, but never writes, the addresses a file holds: ID3's source and file URLs, then comments. Muse takes the track ID from an `open.spotify.com/track/` address or a `spotify:track:` URI among them.
- While Spotify is connected but can't be reached, or turns the app down, a Downtify track waits, and Beatport isn't asked about it meanwhile. Without an app connected, nothing waits for Spotify.
- An exact Spotify match is enough for a Downtify track that Beatport has no match for: with every Required field it is Ready, without one it is a Missing field card, not a No match card.
- Spotify's cover isn't used. Beatport's is preferred (#54), and a Downtify file already has the one Spotify has.
- Asking Spotify a new question as sure as the one its match answered, such as after the user corrects the ISRC, replaces the match, or drops it when Spotify has none. There is no card to settle it on.
- Spotify's answers aren't the user's actions and don't go into the Journal, as Beatport's aren't (ADR-0021).
