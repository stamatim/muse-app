# ADR-0011: One keeper; losers to cold storage; unplayable deleted

Status: **Accepted**

## Decision

Each work has one keeper in the library, chosen by quality, metadata, and art. Same-format duplicates are rejected. A non-keeper in another format is moved to `cold storage`. A file the user judges unplayable is deleted and never cold-stored.

## Context

The user wants one honest copy per work without losing a file they might want later. Unplayable files have no future use.

## Consequences

- Cold storage is a real, browsable room.
- Deleting an unplayable file is the only path that removes audio (NFR-302).
- Lighter USB encodes are derivatives Muse creates from the keeper, not second downloads (FR-803–FR-805).
