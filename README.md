# Muse

Local-first music workshop for a DJ library. Files and folders are the source of truth. Muse is the editor and librarian, not a sealed database.

This repository is **macOS-first** (Linux later). **Windows is not supported.** There is no Electron and no webview: the desktop app is [gpuix](https://github.com/remorses/gpuix) (React → GPUI).

Requirements, goals, and design decisions live in [`docs/`](./docs/README.md).

## What this slice is

Phase 0 scaffold plus Phase 1 **library spine**:

1. Vault + rooms (`inbox`, `collection`, `cold storage`)
2. SQLite index cache rebuilt from disk
3. Ingest with yt-dlp into inbox (download receipts are not identity)
4. Rust acoustic identity (same decoded audio = same work)
5. Honest embedded tags + `{artist} - {title}` filenames
6. Explicit processed gate (inbox → collection)
7. DJ library toggle that **moves** one file
8. `.muse/` YAML keyed by identity
9. Manual metadata UI

Not in this slice: hi-fi player, visualizer, mix graph, timed sets, cue/grid.

## Stack

- Desktop: gpuix + Bun + React
- Domain: Effect
- Identity / tags: Rust (`crates/identity`) via napi-rs (`native/identity`)
- Cache: SQLite (`bun:sqlite`)

## Develop

Needs Bun, a current stable Rust toolchain (1.89+), and on macOS the usual gpuix/GPU stack.

```bash
bun install
bun run native:build
bun test
bun run dev
```

`bun run dev` opens the Muse window. Point it at a vault folder. Drop files into `inbox` in Finder, or paste a yt-dlp URL. Identify, tag, mark processed, then toggle DJ library (configure that folder in Settings).

Domain tests do not need a GPU. The native identity crate is covered by `cargo test` and `bun test` after `native:build`.

## Layout

```
apps/desktop          gpuix UI
packages/domain       Effect library workflows
crates/identity       decode + chromaprint + tags
native/identity       napi bindings
```
