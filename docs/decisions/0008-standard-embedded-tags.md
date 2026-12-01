# ADR-0008: Standard embedded tags

Status: **Accepted** (amended 2026-11-25: added ISRC and Catalog Number, dropped Track Number)

## Decision

Muse writes this fixed set of embedded tags into each audio file: Title, Artist, Album Artist, Album, Date, Genres (comma-separated), Cover (embedded art), Remixer, Label, ISRC, Catalog Number.

Which of these are Required fields depends on Source (see `CONTEXT.md`).

## Context

Rekordbox and other tools read embedded tags, not Muse's store. Accurate metadata and art are a top user struggle.

## Consequences

- Honest metadata travels with the file, even outside the vault.
- Several artists or genres in an ID3v2 tag are read as one value, joined with ", ", and written back that way. A date is a year, a month or a day: any other makes an ID3v2 tag unreadable.
- Anything outside this set is a custom `.muse/` field (ADR-0007), not an embedded tag.
