# gpuix → gpui-kit migration

Stamati approved moving Muse off gpuix onto gpui-kit after the Step 1 spike (`muse-kit`). The gpuix app in `apps/desktop` stays the shipped UI until Kit has playback and write paths. Do not delete `packages/domain`.

## Done

| Step | What landed |
| --- | --- |
| 1 | `crates/app` (`muse-kit`): gpui-kit window, read-only track table. Findings in [gpui-kit-spike.md](./gpui-kit-spike.md). |
| 2 | `crates/domain` (`muse-domain`): Rust port of the vault read/write core. `muse-kit` loads the library through this crate instead of its own SQLite reader. |
| 3 | Library screen: rooms, search, DataTable, inspector BPM/key, player bar on `crates/player`. gpuix is unchanged. |

## Step 2 — what is in Rust

`crates/domain` matches `packages/domain` on disk so both apps can open the same vault:

- `cache.sqlite` schema v2 (`bpm`, `musical_key`, `bpm_user_edited`, `key_user_edited`)
- Idempotent migration from unversioned / v1
- `settings.json` and `queue.json` shapes (unknown keys preserved; queue is never written back into settings)
- Rooms / `ResolvedSettings` (inbox, collection, cold storage, duplicates, optional DJ folder)
- BPM and Camelot/Open Key/musical-key normalization
- Library-field merge: tag values never overwrite a user-edited BPM/key
- Incremental `sync_index` and atomic `rebuild_index` (staging cache, then swap)
- `.muse/works/*.yaml` and `schema.yaml` read/write
- Filename sanitizing (for later identify / relocate)

`muse-kit` opens a vault the same way gpuix does: create `.muse/` and `works/` if missing, open `cache.sqlite` read-write (creating it), migrate v1 → v2 in place, and run `sync_index` when the cache is empty or new so on-disk audio shows up. A failed open shows the real error and path in the window, not only stderr. CLI / `MUSE_VAULT` / `settings.json` paths expand `~` and resolve relative and trailing-slash values.

Tag reading goes through `crates/identity` (`muse_identity::probe` / `read_tags`). BPM and key edits are SQLite-only and are never written to audio files.

## Deferred (still TypeScript / later PRs)

Leave these in `packages/domain` until the Kit UI needs them. Do not half-port.

| Area | TS modules | Why it can wait |
| --- | --- | --- |
| Identify / near-miss | `identity.ts`, `identity-policy.ts`, `near-miss.ts`, `identifyPath` / `identifyInbox` | Needs the identity engine + file moves + review UI |
| Ingest / download | `ingest.ts`, `ingestUrl` | yt-dlp, covers, sidecars |
| Relocate / DJ / process / trash | `relocate.ts`, `trash.ts`, `markProcessed`, `setDjLibrary`, `deleteUnplayable` | File moves; Kit inspector shows these read-only |
| Tag write-back | `saveMetadata` → `identity.writeTags` | Inspector tags are read-only; BPM/key stay SQLite-only |
| Job abort | `job-control.ts` | Progress UI |
| napi bridge | `identity-native.ts` and friends | Optional. Not wired: the core is covered by Rust tests, and a second binding would duplicate the TS suite without a Kit caller. Revisit when gpuix should call Rust for cache/settings. |

## Step 3 — library screen

`muse-kit` is no longer a read-only spike. The window is the library: sidebar rooms, search, DataTable, collapsible inspector, player bar.

| Surface | Status |
| --- | --- |
| Rooms | Inbox / Collection / DJ / Cold filter via `IndexCache::for_view`. Collection includes DJ rows (`room IN ('collection','dj')`). Heading is `{room} · {count}`. DJ is hidden when `djLibraryPath` is unset. Starts on Inbox; gpuix does not persist last room either. |
| Search | Filters the current room through `TrackQuery.search`. |
| Table | gpui-kit `DataTable`: cover placeholder, title, artist, album, BPM, key, time, format/quality. Default sort artist ASC. Sort keys go through domain SQL, including Camelot key. Resizable columns, row selection, Enter / double-click to play. Key column follows `keyNotation` from settings.json. |
| Inspector | Right panel. Tags, cover path, mark processed, DJ toggle, and Trash are read-only with a note. BPM and key save through `save_library_fields` into SQLite only (`bpm_user_edited` / `key_user_edited`); never written to files. |
| Player bar | `crates/player` on a background thread. Play/pause (40px circle, idle until a track is loaded), prev/next in the current room list, scrubber, elapsed/remaining, volume, speed cycle `0.5…2` (same speed does not seek, #46). Now-playing title/artist/art placeholder. Waveform / visualizer deferred to phase 4. Linux tests use `MUSE_PLAYER_SILENT=1`. |
| Theme | Stamati `dsHex.dark` mapped in `crates/app/src/theme.rs`. Dark, one accent, 40px hit targets on custom chrome. Sidebar spacing uses the 4px `space` / `GAP` scale in `crates/app/src/space.rs` (px, not rem helpers) so room rows stay inset with `radius.md`. |

`settings.json` is still not written. Volume, mute, speed, and inspector-open are in-memory only.

PR 5C (stable track identity) was not needed.

### Domain sort note

`ORDER BY <composite> DESC` only applied `DESC` to the last expression, so Camelot key DESC did not reverse the wheel. `muse-domain` now applies the direction to each value expression and keeps the nulls-last `CASE` in ASC. `packages/domain` is unchanged (gpuix still has the old SQL).

## Checklist for later steps

- [x] Kit shell: rooms as real filters (`cache.for_view`), search, keyboard list nav
- [x] Inspector: `save_library_fields` for BPM/key
- [ ] Inspector: tag write-back for title/artist/…
- [x] Player: reuse `crates/player` (waveform / queue card in phase 4)
- [ ] Identify / ingest / DJ move / trash
- [ ] Settings UI, command palette, context menus, toasts
- [ ] Packaging `muse-kit` next to (then instead of) the gpuix binary
- [ ] napi only if gpuix still ships and we want one implementation; otherwise delete the TS domain after Kit is the only UI
- [ ] New ADR if Effect is no longer the domain owner (ADR-0002 still describes the gpuix app)

## macOS check (Stamati)

Needs Rust **1.99.1**. Point both apps at the same vault. muse-kit now creates `.muse/` when it is missing.

```bash
# gpuix (shipped app)
bun run dev

# muse-kit (library screen)
cargo run -p muse-kit -- /Users/smtx/Documents/Syncthing/Muse
```

Confirm:

1. Both windows list the same tracks (title, artist, album, BPM, key).
2. Sidebar rooms change the table and the heading count. DJ is hidden unless `djLibraryPath` is set.
3. Search filters the current room. Sort by BPM and Key matches gpuix.
4. Select a row: inspector shows title/artist and BPM/key. Edit BPM/key, blur or Enter; reopen muse-kit — the values persist and gpuix sees them. Files on disk are unchanged.
5. Load a playable row: play/pause circle fills, prev/next walk the current room, scrubber seeks, speed cycles `1× → 1.25× → …` and tapping the same speed does not jump the playhead.
6. Opening muse-kit on a v1 cache upgrades it to schema v2; gpuix still opens the vault.
7. `settings.json` / `queue.json` are unchanged after a muse-kit launch (it does not write them).
8. `cache.sqlite` may gain `schema_meta` + BPM/key columns if the vault was still v1 — that is the intended shared migration.

## Rust pin

`rust-toolchain.toml` and CI stay on **1.99.1** for gpui-kit. Do not drop back to 1.89.
