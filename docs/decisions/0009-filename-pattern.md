# ADR-0009: Filename pattern, default `{artist} - {title}`

Status: **Accepted**

## Decision

Muse names files from a pattern. The default is `{artist} - {title}`. The pattern is configurable.

## Context

Consistent filenames are a named struggle, and the vault must read cleanly in Finder and Rekordbox.

## Consequences

- Renames happen on disk and must be interruption-safe (NFR-301).
- When configurability ships is open (OQ-401).
