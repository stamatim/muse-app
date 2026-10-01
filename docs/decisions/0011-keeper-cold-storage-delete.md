# ADR-0011: One keeper; losers to cold storage; unplayable to the Trash

Status: **Accepted**

## Decision

Each work has one keeper in the library, chosen by quality, metadata, and art. Same-format duplicates are rejected. A non-keeper in another format is moved to `cold storage`. A file the user judges unplayable is moved to the OS Trash (not permanently deleted) and never cold-stored. Muse asks for confirmation before every move to the Trash.

## Context

The user wants one honest copy per work without losing a file they might want later. Unplayable files have no future use in the library. The product owner chose the OS Trash over a permanent delete, with a confirmation step first.

## Consequences

- Cold storage is a real, browsable room.
- Trashing an unplayable file is the only path that removes audio from the library, and Muse never permanently deletes audio (NFR-302).
- No file reaches the Trash without an explicit confirmation (FR-309).
- A mistaken call can be undone from the Trash; emptying it is the user's choice, outside Muse.
- Lighter USB encodes are derivatives Muse creates from the keeper, not second downloads (FR-803–FR-805).
