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
- What the user edits is under `edits` in the Work's file, one line per tag, and null for a tag the user cleared. It wins over the file and every catalog, so a tag that something else overwrites is put back on approval. It belongs to the recording, so its other files get it too.
- Editing writes the file at once, through the Journal, as a cover does. A crash leaves both the tags and the edits, or neither.
- What Beatport said is under `beatport` in the Work's file, and the formats whose cover the user chose are under `ownCovers` (ADR-0021). What Spotify said is under `spotify` (ADR-0022). A field's Origin follows from `edits`, `beatport`, `spotify` and the file, so it isn't kept a second time.
- What the user said of a Version link card is under `versions` in the newer Version's file: the identity of the old Version's Work, `linked` or `separate` (#70). A linked old Version's Library files count as this Work's, so the newer one replaces them.
- The user's genre list and the Beatport genres mapped to it are in `.muse/genres.yaml` (#65). They aren't keyed by identity: a mapping holds for every track. A track's Genre is only ever one of those genres, from the user's edit, a mapping, or a file or catalog value that already is one; any other value is left out, so approving writes no other.
- The exact file layout under `.muse/` is open (OQ-402).
