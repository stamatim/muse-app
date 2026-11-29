# muse-player (set aside)

The hi-fi player leaves v1 ([ADR-0016](../../docs/decisions/0016-v1-is-the-processing-pipeline.md), [ADR-0018](../../docs/decisions/0018-rust-only-behind-napi.md)). This crate and its napi bindings in `native/player` are kept for later but not built, tested or linked by anything.

They are excluded from the Cargo workspace and the Bun workspaces, so running `cargo` or `bun` inside them fails. To bring them back:

1. Move both paths from `exclude` to `members` in the root `Cargo.toml`.
2. Add `native/player` to `workspaces` and to the `native:build` and `test:js` scripts in the root `package.json`.
3. Install ALSA headers on Linux CI (`libasound2-dev`, `pkg-config`).

How the engine behaves is described in [docs/playback.md](../../docs/playback.md). The UI that used it is at the `pre-pivot` git tag.
