# ADR-0006: SQLite is a rebuildable cache

Status: **Accepted**

## Decision

Muse keeps a local SQLite index for speed. It is a cache: deleting it loses nothing, and it can always be rebuilt from the vault and `.muse/`.

## Context

10,000+ tracks need fast queries (NFR-101), but an app-private database as the truth would contradict ADR-0005.

## Consequences

- No user data is written only to SQLite.
- A full rebuild must be correct, and should be fast enough to be routine (target open, OQ-N101).
- Schema changes can drop and rebuild the cache instead of migrating it.
