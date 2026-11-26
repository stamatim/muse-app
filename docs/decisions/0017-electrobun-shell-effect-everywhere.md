# ADR-0017: Electrobun shell, Effect everywhere

Status: **Accepted** (supersedes ADR-0001)

## Decision

Muse is an [Electrobun](https://github.com/blackboardsh/electrobun) app. The main process is Bun and runs the whole domain in Effect 4: workflows, the inbox watcher, Enrichment, file moves, the SQLite cache (Effect SQL on `bun:sqlite`), and settings. The UI is React in the system webview, using Base UI primitives and Tailwind v4, with Effect Atom for server-derived state. The UI and the main process talk only through Effect RPC with schemas shared by both sides.

## Context

The gpuix and gpui-kit app did not feel good to use: unpolished, and slow to build across React → gpuix → gpui → napi. The "no webview" rule was dropped so the UI can use the web tooling the user is fastest and most precise with. Electrobun was chosen over Tauri because its main process is Bun, so Effect can own the backend instead of being limited to the webview, and over Electron because it is lighter and Bun-native.

## Consequences

- Electrobun is young. The domain is a set of Effect services with no knowledge of the shell; windows, menus, and the message channel sit behind a thin adapter, so moving to Electron would cost days, not a rewrite.
- `apps/desktop` (gpuix), `crates/app` (gpui-kit), and `crates/domain` (Rust port of the vault core) are removed. The pre-pivot state is kept under a git tag.
- `packages/domain` is migrated from Effect 3 to Effect 4.
- ADR-0002 still holds: React renders and dispatches intents; it holds no library rules.
