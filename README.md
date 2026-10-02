# Muse

Local-first music workshop for a DJ library. Files and folders are the source of truth. Muse is the editor and librarian, not a sealed database.

This repository is **macOS-first** (Linux later). **Windows is not supported.** There is no Electron and no webview: the desktop app is [gpuix](https://github.com/remorses/gpuix) (React → GPUI).

Requirements, goals, and design decisions live in [`docs/`](./docs/README.md).

## What this slice is

Phase 0 scaffold, Phase 1 **library spine**, and Phase 2 **hi-fi listen player**:

1. Vault + rooms (`inbox`, `collection`, `cold storage`)
2. SQLite index cache rebuilt from disk
3. Ingest with yt-dlp into inbox (download receipts are not identity)
4. Rust acoustic identity (same decoded audio = same work)
5. Honest embedded tags + `{artist} - {title}` filenames
6. Explicit processed gate (inbox → collection)
7. DJ library toggle that **moves** one file
8. `.muse/` YAML keyed by identity
9. Manual metadata UI
10. Native hi-fi playback (Core Audio via cpal on macOS, ALSA on Linux) with React transport only
11. cliamp-style visualizer (mirrored spectrum, waveform, stereo meters)

This player is for listening, not A→B mix tries. Mix graph, timed sets, cue/grid, and `.dmg` packaging are later.

## Stack

- Desktop: gpuix + Bun + React
- Domain: Effect
- Identity / tags: Rust (`crates/identity`) via napi-rs (`native/identity`)
- Playback / visualizer: Rust (`crates/player`) via napi-rs (`native/player`)
- Cache: SQLite (`bun:sqlite`)

## Develop

Needs Bun, a current stable Rust toolchain (1.89+), ALSA headers on Linux (`libasound2-dev`), and on macOS the usual gpuix/GPU stack.

```bash
bun install
bun run native:build
bun test
bun run dev
```

`bun run dev` opens the Muse window. Point it at a vault folder. Drop files into `inbox` in Finder, or paste a yt-dlp URL. Identify, tag, mark processed, then toggle DJ library (configure that folder in Settings). Double-click a playable track (or use the play control) to listen. Space toggles playback; the visualizer cycles spectrum / wave / meters.

If there is no audio device, playback still runs in a silent clock so the visualizer can move. The transport shows `silent output` in that case.

Domain tests do not need a GPU. Native crates are covered by `cargo test` and `bun test` after `native:build`.

## Layout

```
apps/desktop          gpuix UI
packages/domain       Effect library workflows
crates/identity       decode + chromaprint + tags
crates/player         hi-fi output + visualizer FFT
native/identity       napi bindings
native/player         napi bindings
```
