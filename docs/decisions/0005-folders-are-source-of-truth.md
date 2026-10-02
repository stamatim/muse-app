# ADR-0005: Folders are the source of truth

Status: **Accepted**

## Decision

The user picks a library root (the vault). Files and folders on disk are the truth. Rooms are folders: `inbox`, collection, `cold storage`, and a user-configured DJ-library folder. Muse is the editor and librarian, not a sealed database.

## Context

"Obsidian for music files": the user owns the files and the library must be portable. Rekordbox and Finder must see a sane tree without Muse.

## Consequences

- Every state change that matters (processed, DJ library, cold storage) is a file move, so it is visible in Finder.
- Muse must tolerate edits made outside it (NFR-304).
- The DJ-library folder may sit outside the vault (ADR-0015). Those audio files are not carried by a vault copy (NFR-406).
