# gpuix → gpui-kit migration

Stamati approved moving Muse off gpuix onto gpui-kit after the Step 1 spike (`muse-kit`). The gpuix app in `apps/desktop` stays the shipped UI until Kit has playback and write paths. Do not delete `packages/domain`.

## Done

| Step | What landed |
| --- | --- |
| 1 | `crates/app` (`muse-kit`): gpui-kit window, read-only track table. Findings in [gpui-kit-spike.md](./gpui-kit-spike.md). |
| 2 | `crates/domain` (`muse-domain`): Rust port of the vault read/write core. `muse-kit` loads the library through this crate instead of its own SQLite reader. |
| 3 | Library screen: rooms, search, DataTable, inspector BPM/key, player bar on `crates/player`. gpuix is unchanged. |
| 4A | Album art (embedded tags + sidecars, cached off the UI thread), waveform scrubber, in-memory play queue. Settings / command palette / menus / toasts stay in 4B. |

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
| Table | gpui-kit `DataTable`: cover (embedded/sidecar art or letter placeholder), title, artist, album, BPM, key, time, format/quality. Default sort artist ASC. Sort keys go through domain SQL, including Camelot key. Resizable columns, row selection, Enter / double-click to play. Key column follows `keyNotation` from settings.json. |
| Inspector | Right panel. Real cover (96px), tags, mark processed, DJ toggle, and Trash are read-only with a note. BPM and key save through `save_library_fields` into SQLite only (`bpm_user_edited` / `key_user_edited`); never written to files. Play next / Add to queue live here (no row menus this phase). |
| Player bar | `crates/player` on a background thread. Play/pause (40px circle, idle until a track is loaded), shuffle / prev / next / repeat, waveform scrubber (40px hit target, painted-bounds seek), elapsed/remaining, volume, speed cycle `0.5…2` (same speed does not seek, #46). Queue panel above the bar. Linux tests use `MUSE_PLAYER_SILENT=1`. |
| Theme | Stamati `dsHex.dark` mapped in `crates/app/src/theme.rs`. Dark, one accent, 40px hit targets on custom chrome. Sidebar spacing uses the 4px `space` / `GAP` scale in `crates/app/src/space.rs` (px, not rem helpers) so room rows stay inset with `radius.md`. |

`settings.json` is still not written. Volume, mute, speed, and inspector-open stay in-memory. Shuffle, repeat, and the play queue persist to `queue.json` beside settings.json (same file and camelCase path lists as gpuix).

Headless `#[gpui_kit::test]` coverage for art fallback, queue, and scrubber seek lives in the existing `player.rs` / `table.rs` binaries (same four kit test crates as phase 3). Extra gpui-kit test binaries each pull in the full window stack and made GitHub's `lld` SIGBUS while linking in parallel.

PR 5C (stable track identity) was not needed.

## Step 4A — art, waveform, queue

Port of the gpuix cover cache, file-peak scrubber, and play-queue model into `muse-kit`. Playback and peak/cover decode stay off the UI thread (`cx.spawn` + `background_spawn` for covers; `PeakExtractor`'s worker for waveforms; `crates/player` for output). The 2×-speed ring-buffer path in `crates/player` is unchanged.

| Surface | Status |
| --- | --- |
| Album art | Named sidecar (`track.jpg` …) then folder art when the folder looks like an album (same dump-folder + 30-track rules as `cover-cache.ts`), then `muse_identity::read_cover`. Embedded bytes are materialized under `{vault}/.muse/cache/covers` (or `MUSE_COVER_CACHE`). `CoverStore` LRU 256, concurrency 3. Table cover column 32px; inspector 96px; player 40px. Missing art keeps the letter placeholder (not the gpuix disc icon). |
| Waveform scrubber | Replaces the kit `Slider`. `PeakExtractor` folds 256 file buckets to 80 bars off the UI thread and caches under `{vault}/.muse/cache/peaks` (or `MUSE_PEAKS_CACHE`). Played bars use `theme.blue` (Stamati sidebar primary; kit `primary` is gray). Click/drag seek uses painted `on_prepaint` bounds (`(x-left)/width`), 50ms throttle, 40px hit target. Solid accent fill while peaks load or miss. |
| Play queue | Pure model in `crates/app/src/queue.rs` (ahead / next / queued / context / history, shuffle remainder, repeat off/all/one, Mulberry32). Play Next inserts ahead of the list remainder; Add to Queue appends. Next/prev and natural end-of-track (`track_ended`) walk the queue through `crates/player`. Queue panel: now playing, next-up list, move / remove / clear. Shuffle and repeat live on the player bar because advance/retreat depend on them. Saved to `queue.json` beside `settings.json` only after a user/playback queue change (40ms debounce, `MUSE_SETTINGS_DEBOUNCE`, write off the UI thread) — never on startup. Loaded on a successful open; a failed open does not load or save. Missing/corrupt files become an empty queue. Paths not in a non-empty playable set are skipped; an empty or failed playable set is left unpruned so Syncthing lag cannot wipe the sidecar. Unknown gpuix keys round-trip in `extra`. Falls back to the legacy `settings.json` `queue` object when the sidecar is missing. |

### Intentional differences from gpuix

- Cover and peak caches live under the vault (`.muse/cache/{covers,peaks}`) instead of `~/Library/Caches/Muse`. gpuix still uses the home cache and SHA-1 cover filenames; kit uses SHA-256. The two apps do not share thumbnail files.
- Placeholder is the existing kit letter initial, not the gpuix disc glyph.
- Kit writes the same `queue.json` sidecar as gpuix (path lists, shuffle/repeat/seed, unknown keys preserved). It still does not write `settings.json`. Cover filenames stay SHA-256 vs gpuix SHA-1. Kit does not rewrite the sidecar on launch.
- Play Next / Add to Queue are inspector buttons. Row context menus, command palette, app menus, and toasts are phase 4B.
- Seek hit target is 40px (`space::HIT_TARGET`), not gpuix's 36px `PLAYER_SEEK_HIT`. Transport chrome stays 40px from phase 3 (gpuix uses 32px on non-play controls).
- Hover time tooltip on the scrubber is not drawn; elapsed / remaining labels still update while dragging.
- Spectrum visualizer is still deferred.

### Domain sort note

`ORDER BY <composite> DESC` only applied `DESC` to the last expression, so Camelot key DESC did not reverse the wheel. `muse-domain` now applies the direction to each value expression and keeps the nulls-last `CASE` in ASC. `packages/domain` is unchanged (gpuix still has the old SQL).

## Checklist for later steps

- [x] Kit shell: rooms as real filters (`cache.for_view`), search, keyboard list nav
- [x] Inspector: `save_library_fields` for BPM/key
- [ ] Inspector: tag write-back for title/artist/…
- [x] Player: reuse `crates/player` (waveform / queue card in phase 4)
- [x] Album art from tags/sidecars, waveform scrubber, play queue (phase 4A)
- [ ] Identify / ingest / DJ move / trash
- [ ] Settings UI, command palette, context menus, toasts (phase 4B)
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
5. Load a playable row: play/pause circle fills, prev/next walk the queue (list remainder after the current track), waveform fills after peaks extract, click/drag the 40px scrubber to seek, speed cycles `1× → 1.25× → …` and tapping the same speed does not jump the playhead.
6. Select a row with embedded or sidecar art: table cover and inspector cover show the image. A file with no art keeps the letter placeholder. Scrolling the table stays smooth (covers resolve off the UI thread).
7. Inspector **Play next** / **Add to queue**: Play next jumps ahead of the remainder; Add to queue appends. Open the queue panel from the player-bar toggle; reorder, remove, clear. Natural end-of-track advances through that list.
8. Opening muse-kit on a v1 cache upgrades it to schema v2; gpuix still opens the vault.
9. `settings.json` is unchanged. `queue.json` beside it should round-trip with gpuix (quit with a queue in one app, open the other). A missing or corrupt sidecar starts empty; deleted files drop out of the restored queue.
10. `cache.sqlite` may gain `schema_meta` + BPM/key columns if the vault was still v1 — that is the intended shared migration. `{vault}/.muse/cache/covers` and `peaks` may appear; that is kit thumbnail/waveform cache, not a gpuix file.

## Rust pin

`rust-toolchain.toml` and CI stay on **1.99.1** for gpui-kit. Do not drop back to 1.89.
