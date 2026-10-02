# ADR-0008: Standard embedded tags

Status: **Accepted**

## Decision

Muse writes this fixed set of embedded tags into each audio file: Title, Artist, Album Artist, Album, Date, Track Number (optional), Genres (comma-separated), Cover (embedded art), Remixer, Label.

## Context

Rekordbox and other tools read embedded tags, not Muse's store. Accurate metadata and art are a top user struggle.

## Consequences

- Honest metadata travels with the file, even outside the vault.
- Anything outside this set is a custom `.muse/` field (ADR-0007), not an embedded tag.
