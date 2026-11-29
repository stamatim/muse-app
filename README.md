# Muse

A Mac desktop app that gets new music from arrival to rekordbox: it fills in tags, checks names and duplicates, and moves approved tracks from the Inbox into the Library. Files and folders are the source of truth.

v1 is the processing pipeline only ([ADR-0016](./docs/decisions/0016-v1-is-the-processing-pipeline.md)). It will be an Electrobun app with an Effect domain ([ADR-0017](./docs/decisions/0017-electrobun-shell-effect-everywhere.md)), Rust only behind napi ([ADR-0018](./docs/decisions/0018-rust-only-behind-napi.md)), and a Quiet Craft UI ([ADR-0019](./docs/decisions/0019-quiet-craft-design-system.md)).

- Spec: [#54](https://github.com/stamatim/muse-app/issues/54)
- Domain language: [`CONTEXT.md`](./CONTEXT.md)
- Decisions and other docs: [`docs/`](./docs/README.md)

## Where things are

There is no app to run yet. The repo holds the parts of the earlier app that carry over. That app (gpuix, gpui-kit and the Rust domain port) is at the `pre-pivot` git tag.

```
packages/domain       Effect library workflows
crates/identity       decode, acoustic identity, tags (Rust)
native/identity       napi bindings for crates/identity
crates/player         set aside, not built (see its README)
native/player         set aside, not built
```

## Develop

Needs Bun 1.4+ and Rust 1.99.1 (pinned in `rust-toolchain.toml`).

```bash
bun install
bun run test        # builds the native module, then cargo and Bun tests
bun run typecheck
bun run lint
bun run format:check
```
