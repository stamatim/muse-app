# Muse

A Mac desktop app that gets new music from arrival to rekordbox: it fills in tags, checks names and duplicates, and moves approved tracks from the Inbox into the Library. Files and folders are the source of truth.

v1 is the processing pipeline only ([ADR-0016](./docs/decisions/0016-v1-is-the-processing-pipeline.md)). It is an Electrobun app with an Effect domain ([ADR-0017](./docs/decisions/0017-electrobun-shell-effect-everywhere.md)), Rust only behind napi ([ADR-0018](./docs/decisions/0018-rust-only-behind-napi.md)), and a Quiet Craft UI ([ADR-0019](./docs/decisions/0019-quiet-craft-design-system.md)).

- Spec: [#54](https://github.com/stamatim/muse-app/issues/54)
- Domain language: [`CONTEXT.md`](./CONTEXT.md)
- Decisions and other docs: [`docs/`](./docs/README.md)

## Where things are

So far the app opens a vault, shows the Inbox filling live, checks each track, lets you edit its tags and approves it into the Library. A track's genre only ever comes from your own list, with each Beatport genre mapped to one of yours once. The Inbox works from the keyboard, and ⌘K lists every action. The Library is a searchable table, kept fast at 10,000+ tracks, with the same inspector and tag editing as the Inbox. It never swaps a file that rekordbox uses without asking. Every change is journaled, so it can be undone and survives a crash. The earlier app (gpuix, gpui-kit and the Rust domain port) is at the `pre-pivot` git tag.

```
apps/desktop          Electrobun shell and React view
packages/contract     RPC schemas shared by the view and the domain
packages/domain       Effect library workflows
crates/identity       decode, acoustic identity, tags (Rust)
crates/rekordbox      which files rekordbox has, read-only (Rust)
native/identity       napi bindings for both
crates/player         set aside, not built (see its README)
native/player         set aside, not built
```

## Develop

Needs Bun 1.4+ and Rust 1.99.1 (pinned in `rust-toolchain.toml`).

```bash
bun install
bun run dev         # builds everything and opens the app
bun run test        # builds the native module, then cargo and Bun tests
bun run typecheck
bun run lint
bun run format:check
```

The first `bun run dev` or `bun run typecheck` downloads Electrobun's toolchain, called Hutch, into `~/.hutch`. Set `HUTCH_HOME` to put it elsewhere.

To try the app on a throwaway vault, point it at its own state file:

```bash
MUSE_STATE_FILE=/tmp/muse-machine.json bun run dev
```
