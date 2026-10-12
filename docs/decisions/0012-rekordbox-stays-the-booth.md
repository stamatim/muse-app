# ADR-0012: Rekordbox stays the booth

Status: **Accepted**

## Decision

Muse replaces Crates, not Rekordbox. Analyze, grid, hot/memory cues, and performance stay in Rekordbox. A→B mix tries happen in Rekordbox and on decks, not in Muse's player.

## Context

Rekordbox already owns the booth well. The gap is everything before it: acquire, identify, keep honest, organize, prepare sets.

## Consequences

- Muse's player is single-track (FR-704). A play queue (FR-705) is still one file at a time — not a second deck or A→B mix.
- Muse exports playlists to Rekordbox rather than managing cues.
- Cue/grid in Muse stays on the roadmap for the "later" phase (FR-951).
