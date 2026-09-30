# ADR-0004: Native Rust waveform identity, local only

Status: **Accepted**

## Decision

A track's identity is computed in Rust from its decoded audio, on the machine. Same decoded audio means same work, whatever the filename, tags, store, or container. No MusicBrainz, no Picard, no network lookup. Download receipts (SoundCloud ids, scdl archive) are receipts, not identity.

## Context

Most of the library comes from SoundCloud and DJ tools that are not in MusicBrainz, so fingerprint-plus-catalog is a dead end. Store ids do not cover Beatport or manual downloads, and the same work arrives in several formats.

## Consequences

- Identity is the key for `.muse/` metadata (ADR-0007), duplicate rejection, and keeper selection.
- Matching must tolerate lossy vs lossless encodes of the same master; the tolerance is open (OQ-301).
- Changing the identity algorithm changes keys; a migration path is needed if it ever changes.
