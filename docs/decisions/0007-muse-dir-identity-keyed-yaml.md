# ADR-0007: Custom metadata in `.muse/` as identity-keyed YAML

Status: **Accepted**

## Decision

User-defined fields are stored as YAML under `<vault>/.muse/`, keyed by acoustic identity. The custom schema is empty by default and configured in the app. No sidecar file sits next to any audio file.

## Context

Custom fields must be portable and hand-editable, but music folders (especially the DJ-library folder Rekordbox reads) must stay audio-only. Keying by identity means metadata survives renames and moves.

## Consequences

- Copying the vault, including `.muse/`, carries the system with it.
- DJ-library toggles move one file and nothing else.
- SQLite only caches these values.
- The exact file layout under `.muse/` is open (OQ-402).
