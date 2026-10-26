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
12. Private Apple Silicon `.dmg` for DJ friends (`bun run package:macos`)

This player is for listening, not A→B mix tries. Mix graph, timed sets, and cue/grid are later.

## Stack

- Desktop: gpuix + Bun + React
- Domain: Effect
- Identity / tags: Rust (`crates/identity`) via napi-rs (`native/identity`)
- Playback / visualizer: Rust (`crates/player`) via napi-rs (`native/player`)
- Cache: SQLite (`bun:sqlite`)

## Develop

Needs Bun, a current stable Rust toolchain (1.99.1; required by the gpui-kit spike), ALSA headers on Linux (`libasound2-dev`), and on macOS the usual gpuix/GPU stack. The gpuix app itself still builds with 1.89; the workspace pin is 1.99.1 so `cargo test --workspace` can compile `muse-kit`.

```bash
bun install
bun run native:build
bun test
bun run dev
```

`bun run dev` opens the Muse window. Point it at a vault folder. Drop files into `inbox` in Finder, or paste a yt-dlp URL. Identify, tag, mark processed, then toggle DJ library (configure that folder in Settings). Double-click a playable track (or use the play control) to listen. Space toggles playback; the visualizer cycles spectrum / wave / meters.

If there is no audio device, playback still runs in a silent clock so the visualizer can move. The transport shows `silent output` in that case.

Domain tests do not need a GPU. Native crates are covered by `cargo test` and `bun test` after `native:build`.

## Private Mac `.dmg` (DJ friends)

v1 is a private Apple Silicon disk image. No Homebrew, no auto-update, no Windows, no Electron.

Linux cannot produce a real `.dmg` (`hdiutil` is macOS-only). Do not rename a zip or ISO. The **macos-dmg** GitHub Actions job on `macos-latest` builds `dist/macos/Muse-<version>-darwin-arm64.dmg` and uploads it as the `muse-macos-dmg` artifact.

### On a Mac (Stamati)

Needs Bun 1.4+, Rust 1.99.1, and Xcode CLT. Signing is optional for a private pass-around.

```bash
bun install
bun run package:macos
# dist/macos/Muse-0.1.0-darwin-arm64.dmg
```

That command rebuilds the napi crates in release, `bun build --compile`s `apps/desktop/boot.ts` for `bun-darwin-arm64`, wraps `Muse.app`, and runs `hdiutil create -format UDZO`.

```bash
# include official yt-dlp_macos inside the app (ingest without a PATH install)
bun run package:macos -- --fetch-yt-dlp

# Developer ID, if you have one. Notarization is not wired for v1.
bun run package:macos -- --codesign "Developer ID Application: Your Name (TEAMID)"
```

`MUSE_CODESIGN_IDENTITY` is the same as `--codesign`. Unsigned builds: friends right-click Muse → Open the first time.

```bash
bun run package:macos -- --help
```

### Friends

Open the `.dmg`, drag Muse to Applications. Point it at a vault. Drop files into `inbox`, or paste a yt-dlp URL if `yt-dlp` is bundled or on `PATH`.

Ingest asks yt-dlp for `--write-thumbnail` and embeds JPEG/PNG artwork with Muse’s tag writer (no AtomicParsley). WebP thumbs stay beside the file unless `ffmpeg` is on `PATH` (or `MUSE_FFMPEG`) so they can be converted to JPEG and embedded. Missing ffmpeg is not a failed download — the status bar says so.

### Layout-only (any OS, tests)

```bash
bun run package:macos -- --stub --out-dir /tmp/muse-app-layout
```

Writes `Muse.app` folders + Info.plist. Not a shippable Mac app. `--format dmg` on Linux exits 3 and writes no `.dmg`.

## Layout

```
apps/desktop          gpuix UI (boot.ts is the packaged entry)
packages/domain       Effect library workflows
crates/identity       decode + chromaprint + tags
crates/player         hi-fi output + visualizer FFT
crates/app            gpui-kit spike (`muse-kit`); see docs/gpui-kit-spike.md
native/identity       napi bindings
native/player         napi bindings
scripts/package-macos.ts   Mac .app / .dmg packager
```
