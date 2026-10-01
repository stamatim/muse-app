# ADR-0010: DJ-library toggle moves the file

Status: **Accepted**

## Decision

The DJ library is a built-in Muse toggle. On moves the file into the user-configured DJ-library folder (any path, inside or outside the vault; see ADR-0015); off moves it back to the collection folder. It is one file, never a copy, and it stays a collection member while in the DJ folder.

## Context

Collection is everything the user lives with; DJ library is the subset they would play out. Rekordbox imports from the DJ folder, so membership must be real on disk. Copies would create same-format duplicates, which are not allowed.

## Consequences

- Paths change on toggle, so metadata and cache are keyed by identity, not path.
- Entry is only via the toggle, never a side effect of sets or export (FR-606).