# gpui-kit spike

Step 1 of a possible phased migration off gpuix (React on GPUI) onto [gpui-kit](https://gpui-kit.com). Stamati approved the spike. **`apps/desktop` and `packages/domain` are untouched.** This crate is a second window, not a replacement.

Binary: `muse-kit` (`crates/app`).

```bash
cargo run -p muse-kit -- /path/to/vault
MUSE_VAULT=/path/to/vault cargo run -p muse-kit
```

It opens `{vault}` through `crates/domain` the same way gpuix does: creates `.muse/` if missing, opens `cache.sqlite` read-write, migrates schema v1 → v2, and indexes audio when the cache is empty. `~`, relative, and trailing-slash paths are resolved. No vault argument falls back to `vaultPath` in Muse `settings.json`.

## What worked

- Workspace member next to identity/player, one `Cargo.lock`. Nothing else in the repo depended on GPUI, so Kit's `gpui-pre =0.3.9` pin did not collide. Isolation was not required.
- `DataTable` gave sortable, resizable, virtualized, row-selectable columns with little glue (`TableDelegate` + `TableState`).
- `Sidebar` was enough for a room stub.
- Theme mapping: `Theme::change(Dark)` then `Theme::update` to write Muse hex tokens. Kit documents that mode changes must not share a closure with color edits.
- Headless `#[gpui_kit::test]` ran on Linux (this CI image). `test-support` plus cell `ElementId`s made row and sort assertions straightforward.
- Cache reader accepted both schema v1 (`fields` JSON) and schema v2 (`bpm` / `musical_key` columns). Main now writes v2 via `packages/domain` (PR #45); column values win when both are present.

## What fought back

- Bundled Kit / website snippets still say `gpui-kit = "0.6"` and GPUI `0.3.7`. **0.8.0** is the crates.io latest and pins **`gpui-pre =0.3.9`**. The lockfile is the API authority.
- Kit's install notes want **Rust 1.92+**. Muse was on **1.89.0**. `oo7 0.6.0` refuses 1.89; `gpui-pre-util 0.3.9` uses `slice::as_array()`, which is still unstable on 1.92. Current stable **1.99.1** compiles it. This spike bumps `rust-toolchain.toml` and CI to **1.99.1** so `cargo test --workspace` can compile Kit. Identity/player do not need 1.99; the pin is for Kit. A separate lockfile would have avoided the bump but would have split `cargo test --workspace`.
- First compile of GPUI + Kit is large. Linux needs fontconfig / Wayland / X11 / Vulkan / WebKit headers that the existing audio CI job did not install.
- `ThemeColor` is a 100+ field struct. There is no "import these CSS variables" helper; the mapping is hand-written.
- Cell text is not automatically queryable. Tests need `.id(...).test_support()` on the cells you care about.
- Icon names (`IconName::…`) are Kit's set, not Muse's gpuix icon map.

## Gaps vs the current UI

The spike is a library grid. It does not have:

| Current gpuix surface | Kit spike |
| --- | --- |
| Application menu, ⌘K palette, sort menu | Missing |
| Metadata inspector, tag editing, custom fields | Missing |
| Player bar, seek, visualizer, waveform | Missing (`crates/player` still exists; no UI) |
| Inbox ingest, identify, DJ toggle, trash, undo | Missing |
| Covers, playing indicator, virtual-list row chrome | Missing |
| Settings, vault picker, status toasts | Path + count only |
| AccessKit roles already wired in gpuix 0.8 | Kit has AccessKit; we only labeled a few nodes |

A full migration is every screen, every shortcut, playback, and the napi boundary — not "swap the table widget."

## GPUI version story

| Piece | Version |
| --- | --- |
| Production desktop | `@gpuix/react` / `@gpuix/native` **0.8.0** (GPUI inside the Node addon; not a Cargo dep) |
| This spike | `gpui-kit` **0.8.0** → `gpui-pre` **=0.3.9** (and matching `gpui-pre-*` crates) |
| Existing Rust crates | no GPUI |

gpuix 0.8 and Kit 0.8 are **not** the same GPUI type universe. Do not link them in one process. A phased migration keeps the gpuix app shipping while Kit screens land as a second binary (this spike), then replaces windows one at a time, and only then drops gpuix.

## Build size and compile time

Measured on this Linux agent (x86_64, rustc 1.99.1). Times include compiling GPUI; identity/player are unchanged.

| Check | Result |
| --- | --- |
| First `cargo test -p muse-kit` after fetching crates (debug, Kit + GPUI) | ~2.5 min to a clean typecheck; crate download + lock was extra |
| Incremental `cargo test -p muse-kit` | ~2 s |
| `cargo build -p muse-kit --release` | 3 min 47 s |
| Release binary `target/release/muse-kit` | **53 MB** (55,406,384 bytes, stripped symbols via default) |

Identity/player compile times should stay in the same ballpark; they do not depend on Kit. Workspace `cargo test --workspace` now also typechecks GPUI.

## Go / no-go

**Go — with a long phase plan, not a rewrite weekend.**

Kit can render the library grid Muse actually wants (columns, sort, resize, virtualization, selection) in native Rust, themed close to Stamati's tokens, and tested on Linux CI. The table alone is a better fit than the current three-column virtual list.

Do **not** flip `apps/desktop` in one PR. gpuix still owns menus, inspector, player, waveform, and the Effect workflows. Kit's GPUI pin is independent of gpuix 0.8.

Rough effort if we proceed (engineering work, not calendar):

1. **Shell** — window chrome, sidebar rooms, search, keyboard list nav, settings stub. Medium.
2. **Library table** — this spike, plus covers, playing row, multi-select, inspector selection. Medium.
3. **Inspector + metadata write-back** — talk to `@muse/domain` (napi or a Rust port of the Effect layer). Large; this is the real risk.
4. **Player + visualizer + waveform** — reuse `crates/player`, rewrite the React transport in GPUI. Large.
5. **Menus, palette, ingest, identify, DJ move, packaging** — Large.

Ballpark for feature parity: **on the order of a full UI rewrite** of `apps/desktop` (thousands of lines of React plus tests), plus a decision on whether domain stays Effect-behind-napi or moves into Rust. The table/theme/CI slice was the cheap part; inspector + player + domain bridge dominate.

Recommended next step if this spike looks right on a Mac: keep `muse-kit` as a nightly/dev binary, grow the table/inspector against a real vault, and leave gpuix as the shipped app until playback and write paths exist in Kit.

**Step 2 (merged after this spike):** `crates/domain` ports the vault read/write core. `muse-kit` reads the library through that crate. See [gpui-kit-migration.md](./gpui-kit-migration.md).

## macOS run

Needs Xcode CLT and Rust **1.99.1** (`rust-toolchain.toml`). Kit will not compile on 1.89.

```bash
git checkout <this-branch>
cargo run -p muse-kit -- /path/to/your/vault
```

Point it at a vault that already has `.muse/cache.sqlite` from a normal Muse launch. `MUSE_SETTINGS_PATH` works the same as the gpuix app if you want a throwaway settings file.
