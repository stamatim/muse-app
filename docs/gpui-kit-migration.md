# gpuix → gpui-kit migration

Stamati approved moving Muse off gpuix onto gpui-kit after the Step 1 spike (`muse-kit`). The gpuix app in `apps/desktop` stays the shipped UI until Kit has playback and write paths. Do not delete `packages/domain`.

## Done

| Step | What landed |
| --- | --- |
| 1 | `crates/app` (`muse-kit`): gpui-kit window, read-only track table. Findings in [gpui-kit-spike.md](./gpui-kit-spike.md). |
| 2 | `crates/domain` (`muse-domain`): Rust port of the vault read/write core. `muse-kit` loads the library through this crate instead of its own SQLite reader. |
| 3 | Library screen: rooms, search, DataTable, inspector BPM/key, player bar on `crates/player`. gpuix is unchanged. |
| 4A | Album art (embedded tags + sidecars, cached off the UI thread), waveform scrubber, in-memory play queue. Settings / command palette / menus / toasts stay in 4B. |
| 4B | Settings view + `settings.json` read/write (atomic, unknown keys, no startup write). Command palette, macOS app menus, row context menus, toasts. Parity checklist below. |
| 5A | Write paths in muse-kit: identify, ingest, process, DJ relocate, Cold, trash (OS trash + undo), tag write-back. gpuix stays shipped; DMG switch is 5B. |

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
| napi bridge | `identity-native.ts` and friends | Optional. Not wired: the core is covered by Rust tests, and a second binding would duplicate the TS suite without a Kit caller. Revisit when gpuix should call Rust for cache/settings. |

Identify / ingest / relocate / trash / tag write-back / job abort now live in `crates/domain` (`library_actions`, `relocate`, `trash`, `ingest`, `near_miss`, `job`) and are wired in `muse-kit`. gpuix still calls the TypeScript copies so both apps can share a vault until 5B.

## Step 3 — library screen

`muse-kit` is no longer a read-only spike. The window is the library: sidebar rooms, search, DataTable, collapsible inspector, player bar.

| Surface | Status |
| --- | --- |
| Rooms | Inbox / Collection / DJ / Cold filter via `IndexCache::for_view`. Collection includes DJ rows (`room IN ('collection','dj')`). Heading is `{room} · {count}`. DJ is hidden when `djLibraryPath` is unset. Starts on Inbox; gpuix does not persist last room either. |
| Search | Filters the current room through `TrackQuery.search`. |
| Table | gpui-kit `DataTable`: cover (embedded/sidecar art or letter placeholder), title, artist, album, BPM, key, time, format/quality. Default sort artist ASC. Sort keys go through domain SQL, including Camelot key. Resizable columns, row selection, Enter / double-click to play. Key column follows `keyNotation` from settings.json. |
| Inspector | Right panel. Real cover (96px). Tags are editable and **Save tags** writes title/artist/… (and optional cover file) through `save_metadata` / `muse_identity::write_tags` — never BPM or key. BPM and key stay SQLite-only (`save_library_fields`). Play next / Add to queue sit under the title. Mark processed, DJ toggle, and Trash (confirm in-panel) run the same file moves as gpuix. |
| Player bar | `crates/player` on a background thread. Play/pause (40px circle, idle until a track is loaded), shuffle / prev / next / repeat, waveform scrubber (40px hit target, painted-bounds seek), elapsed/remaining, volume, speed cycle `0.5…2` (same speed does not seek, #46). Queue panel above the bar. Linux tests use `MUSE_PLAYER_SILENT=1`. |
| Theme | Stamati `dsHex.dark` mapped in `crates/app/src/theme.rs`. Dark, one accent, 40px hit targets on custom chrome. Sidebar spacing uses the 4px `space` / `GAP` scale in `crates/app/src/space.rs` (px, not rem helpers) so room rows stay inset with `radius.md`. |

Volume, mute, speed, inspector-open, key notation, and folder paths persist to `settings.json` (same file and camelCase keys as gpuix). Shuffle, repeat, and the play queue persist to `queue.json` beside it.

Headless `#[gpui_kit::test]` coverage for art fallback, queue, and scrubber seek lives in the existing `player.rs` / `table.rs` binaries (same four kit test crates as phase 3). Extra gpui-kit test binaries each pull in the full window stack and made GitHub's `lld` SIGBUS while linking in parallel.

PR 5C (stable track identity) was not needed.

## Step 4A — art, waveform, queue

Port of the gpuix cover cache, file-peak scrubber, and play-queue model into `muse-kit`. Playback and peak/cover decode stay off the UI thread (`cx.spawn` + `background_spawn` for covers; `PeakExtractor`'s worker for waveforms; `crates/player` for output). The 2×-speed ring-buffer path in `crates/player` is unchanged.

| Surface | Status |
| --- | --- |
| Album art | Named sidecar (`track.jpg` …) then folder art when the folder looks like an album (same dump-folder + 30-track rules as `cover-cache.ts`), then `muse_identity::read_cover`. Embedded bytes are materialized under `{vault}/.muse/cache/covers` (or `MUSE_COVER_CACHE`). `CoverStore` LRU 256, concurrency 3. Table cover column 32px; inspector 96px; player 40px. Missing art keeps the letter placeholder (not the gpuix disc icon). |
| Waveform scrubber | Replaces the kit `Slider`. `PeakExtractor` folds 256 file buckets to 80 bars off the UI thread and caches under `{vault}/.muse/cache/peaks` (or `MUSE_PEAKS_CACHE`). Played bars use `theme.blue` (Stamati sidebar primary; kit `primary` is gray). Click/drag seek uses painted `on_prepaint` bounds (`(x-left)/width`), 50ms throttle, 40px hit target. Solid accent fill while peaks load or miss. |
| Play queue | Pure model in `crates/app/src/queue.rs` (ahead / next / queued / context / history, shuffle remainder, repeat off/all/one, Mulberry32). Play Next inserts ahead of the list remainder; Add to Queue appends. Next/prev and natural end-of-track (`track_ended`) walk the queue through `crates/player`. Queue panel: now playing, next-up list, move / remove / clear. Shuffle and repeat live on the player bar because advance/retreat depend on them. Saved to `queue.json` beside `settings.json` only after a user/playback queue change (40ms debounce, `MUSE_SETTINGS_DEBOUNCE`, write off the UI thread; a change still waiting is written on quit or window close) — never on startup. Loaded on a successful open; a failed open does not load or save. Missing/corrupt files become an empty queue. Paths not in a non-empty playable set are skipped; an empty or failed playable set is left unpruned so Syncthing lag cannot wipe the sidecar. Unknown gpuix keys round-trip in `extra`. Falls back to the legacy `settings.json` `queue` object when the sidecar is missing. |

### Intentional differences from gpuix

- Cover and peak caches live under the vault (`.muse/cache/{covers,peaks}`) instead of `~/Library/Caches/Muse`. gpuix still uses the home cache and SHA-1 cover filenames; kit uses SHA-256. The two apps do not share thumbnail files.
- Placeholder is the existing kit letter initial, not the gpuix disc glyph.
- Kit writes the same `queue.json` sidecar as gpuix (path lists, shuffle/repeat/seed, unknown keys preserved). Cover filenames stay SHA-256 vs gpuix SHA-1. Kit does not rewrite the sidecar on launch.
- Play Next / Add to Queue are inspector buttons and also row context-menu / palette / app-menu commands (phase 4B).
- Seek hit target is 40px (`space::HIT_TARGET`), not gpuix's 36px `PLAYER_SEEK_HIT`. Transport chrome stays 40px from phase 3 (gpuix uses 32px on non-play controls).
- Hover time tooltip on the scrubber is not drawn; elapsed / remaining labels still update while dragging.
- Spectrum visualizer is still deferred.

### Domain sort note

`ORDER BY <composite> DESC` only applied `DESC` to the last expression, so Camelot key DESC did not reverse the wheel. `muse-domain` now applies the direction to each value expression and keeps the nulls-last `CASE` in ASC. `packages/domain` is unchanged (gpuix still has the old SQL).

## Step 4B — settings, palette, menus, toasts

Port of gpuix settings, command palette, track menus, and toasts into `muse-kit`. Write paths landed in 5A.

| Surface | Status |
| --- | --- |
| Settings.json | Same path as gpuix (`~/Library/Application Support/Muse/settings.json` or `MUSE_SETTINGS_PATH`). Read on launch; write only after a user/settings mutation (40ms debounce, `MUSE_SETTINGS_DEBOUNCE`, atomic `.tmp` + `.bak`, off the UI thread; a change still waiting is written on quit or window close). Unknown keys round-trip in `extra`. A corrupt file without a usable `.bak` leaves `settings_path` unset so later writes cannot clobber it. Missing files stay missing until the first change. CLI / `MUSE_VAULT` is session-only and is not written unless the user Saves paths. Queue still lives in `queue.json`, never folded back into settings. |
| Settings view | Sidebar Settings row. Folders: vault, collection, DJ library, filename pattern, Save paths, browse (osascript / zenity / kdialog). Metadata: Camelot vs musical key (`Switch`), custom schema fields. Same copy as gpuix `settings-pane.tsx`. |
| Command palette | ⌘K / `secondary-k`. Same command ids, titles, groups, and enablement as `command-palette.ts`. Overlay in the window (`command-palette`) so tests can find it. Kit `Command` filters by substring; gpuix requires every whitespace token. |
| App menus | Native `cx.set_menus` (Muse / View / Playback / Track / Library). gpuix had no macOS menu bar — this is new chrome that maps the same commands. |
| Row context menus | Right-click a table row: Play, Play next, Add to queue, Reveal in Finder, Copy path, Identify, Mark processed, DJ on/off, Cold, Trash. Enablement matches `track-actions.ts`. |
| Toasts | Kit `Notification`, bottom-right, max 3. Same copy as gpuix for reveal / copy / rebuild-failed / bulk move / identify / trash / ingest / undo. Success/info autohide (kit 5s vs gpuix 4s); errors and Undo stay. Rebuild / identify-inbox success is status-bar only, matching gpuix `jobs.act`. |

### Intentional differences (4B)

- Accent is Stamati `theme.blue` (`#1447e6`), not the older Muse `#007BFF`.
- Palette search is kit substring match, not gpuix token-every.
- Native macOS menus exist in kit; gpuix used palette + sidebar + row menus only.
- Palette is an in-window overlay, not a kit `Dialog`, so `command-palette` is queryable in tests.
- Copy path writes the GPUI clipboard and also tries `pbcopy` / `wl-copy`. Toast is success after the GPUI write.

## Step 5A — write paths

Port of gpuix identify / ingest / process / DJ / Cold / trash / tag write-back into `muse-domain` + `muse-kit`. File moves match `packages/domain`: never overwrite an existing destination, EXDEV copy-to-partial then rename, trash is Freedesktop/macOS Trash (never unlink), BPM/key stay SQLite-only.

| Surface | Status |
| --- | --- |
| Identify inbox / selected | `identify_inbox` / `identify_path` off the UI thread. Inbox **Identify** button, palette `lib-identify` / `track-identify`, app menu, row menu. Near-miss pairs persist in `.muse/near-misses.yaml` and show **Same work / Keep both / Dismiss**. |
| Ingest URL | Inbox field + **Download**. yt-dlp + optional ffmpeg, same cover notes as gpuix. Missing yt-dlp toasts the domain error. |
| Mark processed | Moves a playable unprocessed inbox track into collection and switches the room. |
| DJ on/off | Relocates to/from `djLibraryPath`. Undo restores the previous room. |
| Cold | Relocates out of collection/DJ/inbox into cold storage. Undo restores. |
| Trash | Confirm in the inspector. Moves to OS trash (same locations as gpuix). Undo restores. Never permanent delete. |
| Tag write-back | Inspector **Save tags** writes title/artist/album/… and optional cover bytes. `AudioTags::for_write_back` zeros BPM/key so they are never written to files. |
| Job cancel | Palette **Cancel** sets `JobToken` for identify / ingest / rebuild. Cancelled jobs toast `format_cancelled`. Playback is not blocked. |

### Intentional differences (5A)

- Kit does not show gpuix's unsaved-tags dirty dialog when changing rows; Save tags is explicit.
- Play / Play next / Add to queue sit above the tag fields so 40px controls stay on screen; gpuix keeps them in the Playback card under tags.
- Identify-inbox success is status-bar only (gpuix `jobs.act`); selected identify / process / DJ / cold / trash / ingest toast `summarizeBulk` / `formatIngestStatus`.
- Progress is the status line, not a determinate bar.
- Tag inputs use kit `Input::small()`; action buttons stay 40px.

## Parity checklist (gpuix → muse-kit)

Gate for phase 5 (switch DMG packaging, remove gpuix). **done** / **intentionally different** / **missing**.

| gpuix feature | muse-kit |
| --- | --- |
| Vault open (`.muse/`, cache v2, `sync_index` when empty) | done |
| CLI / `MUSE_VAULT` / `settings.json` vaultPath, `~` expand | done |
| Rooms: Inbox / Collection / DJ / Cold + counts | done |
| Hide DJ until `djLibraryPath` is set | done |
| Search in current room | done |
| Track table: cover, title, artist, album, BPM, key, time, format | done |
| Sort (artist default ASC, Camelot key SQL) | done (kit applies DESC to every sort expression; gpuix SQL still last-expression only) |
| Row selection, Enter / double-click play | done |
| Inspector: tags, cover, BPM/key | done (BPM/key SQLite-only; tags writable in 5A) |
| Inspector: Play next / Add to queue | done (placed above tags so 40px hits stay visible) |
| Inspector: mark processed / DJ / Trash | done (Trash confirms in-panel, same copy as gpuix) |
| Tag write-back (title/artist/cover file tags) | done (BPM/key never written to files) |
| Player bar: play/pause, prev/next, volume, mute, speed | done |
| Waveform scrubber, file peaks cache | done |
| Album art (sidecar, folder, embedded) | done (vault `.muse/cache/covers`, SHA-256; gpuix home cache SHA-1) |
| Play queue model + `queue.json` | done |
| Queue panel (reorder, remove, clear, shuffle, repeat) | done |
| `settings.json` read | done |
| `settings.json` write (atomic, unknown keys, no startup write, no clobber on corrupt load) | done |
| Settings: vault / collection / DJ / filename pattern | done |
| Settings: Camelot vs musical key | done |
| Settings: custom metadata schema | done |
| Settings: folder picker | done |
| Persist volume / mute / speed / inspector-open | done |
| Persist sidebar / inspector widths | intentionally different (kit panes are fixed width) |
| Command palette (same ids + ⌘K) | done (substring match vs token-every) |
| Row context menus | done |
| macOS application menu | intentionally different (new in kit; gpuix had none) |
| Toasts: Revealed in Finder / Path copied / copy-reveal errors | done (kit autohide 5s vs 4s) |
| Toasts: bulk move / identify / trash / ingest / undo | done (`summarizeBulk`, Undo on relocate/trash; kit autohide 5s vs 4s) |
| Toasts: job failed / cancelled | done (identify / ingest / rebuild honor `JobToken`) |
| Identify inbox / identify selected | done |
| Ingest / download URL | done |
| Relocate / DJ library copy / cold / trash / undo | done |
| Near-miss review | done |
| Job abort / progress UI | done (cancel + status line; no determinate bar — intentionally different) |
| Spectrum visualizer | intentionally different (deferred; not part of write-path parity) |
| Hover time tooltip on scrubber | intentionally different (elapsed/remaining still update) |
| Letter vs disc art placeholder | intentionally different (letter initial) |
| Cover/peak cache location | intentionally different (vault vs `~/Library/Caches/Muse`) |
| Title bar / window chrome | intentionally different (kit native window) |
| Pane drag-resize | intentionally different (fixed pane widths) |
| gpuix DMG packaging | missing (phase 5B) |

## Checklist for later steps

- [x] Kit shell: rooms as real filters (`cache.for_view`), search, keyboard list nav
- [x] Inspector: `save_library_fields` for BPM/key
- [x] Inspector: tag write-back for title/artist/…
- [x] Player: reuse `crates/player` (waveform / queue card in phase 4)
- [x] Album art from tags/sidecars, waveform scrubber, play queue (phase 4A)
- [x] Settings UI, command palette, context menus, toasts (phase 4B)
- [x] Identify / ingest / DJ move / trash
- [ ] Packaging `muse-kit` next to (then instead of) the gpuix binary (phase 5B)
- [ ] napi only if gpuix still ships and we want one implementation; otherwise delete the TS domain after Kit is the only UI
- [ ] New ADR if Effect is no longer the domain owner (ADR-0002 still describes the gpuix app)

## macOS check (Stamati)

Needs Rust **1.99.1**. Point both apps at the same vault. muse-kit now creates `.muse/` when it is missing.

```bash
# gpuix (shipped app)
bun run dev

# muse-kit (library screen + settings / palette / menus)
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
9. `queue.json` beside settings.json should round-trip with gpuix (quit with a queue in one app, open the other). A missing or corrupt sidecar starts empty; deleted files drop out of the restored queue.
10. `settings.json` now round-trips with gpuix: change volume, mute, speed, inspector, or key notation in kit, reopen gpuix (and the reverse). Unknown keys stay. A CLI vault must not overwrite `vaultPath` until you click **Save paths**. A corrupt settings file without a `.bak` must stay untouched.
11. ⌘K opens the command palette. Right-click a row for Play / Play next / Add to queue / Reveal / Copy path / Identify / process / DJ / Cold / Trash. Those write paths now run in kit (toasts match gpuix). Use a **copy** of a few tracks, not the Syncthing vault, to try them.
12. `cache.sqlite` may gain `schema_meta` + BPM/key columns if the vault was still v1 — that is the intended shared migration. `{vault}/.muse/cache/covers` and `peaks` may appear; that is kit thumbnail/waveform cache, not a gpuix file.
13. On a copy of a few files: Identify inbox, Save tags (title/artist — BPM/key stay SQLite-only), Mark processed, DJ on/off, Cold, Trash + Undo. Confirm the source file is never overwritten or unlinked on failure. Cancel a long Identify from the palette.

## Rust pin

`rust-toolchain.toml` and CI stay on **1.99.1** for gpui-kit. Do not drop back to 1.89.
