# ADR-0018: Rust only where TypeScript can't do the job

Status: **Accepted**

## Decision

Rust is limited to four jobs, exposed to Bun through napi: decoding audio and computing acoustic identity (`crates/identity`), reading and writing embedded tags (`lofty`), lossless WAV → AIFF conversion, and reading rekordbox's `master.db` read-only (`rbox`). Everything else is Effect.

## Context

The previous app had Rust and TypeScript implementations of the same vault logic, which doubled the work. These four jobs need native speed or have no good TypeScript library; nothing else does.

## Consequences

- The napi boundary is narrow and uses plain data: paths in, tags, identities, and rekordbox rows out. No library rules live in Rust.
- Reading `master.db` relies on a reverse-engineered SQLCipher key. If it fails, Muse reports "rekordbox status unknown" and asks before any swap. Muse never writes to rekordbox's database: it opens a private copy of it, because even a read-only SQLite connection can create a `-shm` file and take locks.
- `rbox` is pinned to 0.1.5, the last release under MIT or Apache-2.0. Later ones are GPL-3.0, which would reach Muse itself as soon as a build is shared.
- The player crates (`crates/player`, `native/player`) are set aside with the player (ADR-0016), not deleted.
