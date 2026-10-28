# gpuix → gpui-kit migration

Stamati approved moving Muse off gpuix onto gpui-kit after the Step 1 spike (`muse-kit`). The gpuix app in `apps/desktop` stays the shipped UI until Kit has playback and write paths. Do not delete `packages/domain`.

## Done

| Step | What landed |
| --- | --- |
| 1 | `crates/app` (`muse-kit`): gpui-kit window, read-only track table. Findings in [gpui-kit-spike.md](./gpui-kit-spike.md). |
| 2 | `crates/domain` (`muse-domain`): Rust port of the vault read/write core. `muse-kit` loads the library through this crate instead of its own SQLite reader. |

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
| Relocate / DJ / process / trash | `relocate.ts`, `trash.ts`, `markProcessed`, `setDjLibrary`, `deleteUnplayable` | File moves; Kit has no inspector or actions yet |
| Tag write-back | `saveMetadata` → `identity.writeTags` | Inspector; BPM/key must stay off this path |
| Job abort | `job-control.ts` | Progress UI |
| napi bridge | `identity-native.ts` and friends | Optional. Not wired: the core is covered by Rust tests, and a second binding would duplicate the TS suite without a Kit caller. Revisit when gpuix should call Rust for cache/settings. |

## Checklist for later steps

- [ ] Kit shell: rooms as real filters (`cache.for_view`), search, keyboard list nav
- [ ] Inspector: `save_library_fields` for BPM/key; tag write-back only for title/artist/…
- [ ] Player: reuse `crates/player`
- [ ] Identify / ingest / DJ move / trash
- [ ] Packaging `muse-kit` next to (then instead of) the gpuix binary
- [ ] napi only if gpuix still ships and we want one implementation; otherwise delete the TS domain after Kit is the only UI
- [ ] New ADR if Effect is no longer the domain owner (ADR-0002 still describes the gpuix app)

## macOS check (Stamati)

Needs Rust **1.99.1**. Point both apps at the same vault. muse-kit now creates `.muse/` when it is missing.

```bash
# gpuix (shipped app)
bun run dev

# muse-kit (Kit spike, now via crates/domain)
cargo run -p muse-kit -- /path/to/your/vault
```

Confirm:

1. Both windows list the same tracks (title, artist, album, BPM, key).
2. A user-edited BPM/key in gpuix still shows in muse-kit after a refresh.
3. Opening muse-kit on a v1 cache upgrades it to schema v2; gpuix still opens the vault.
4. `settings.json` / `queue.json` are unchanged after a muse-kit launch (it does not write them).
5. `cache.sqlite` may gain `schema_meta` + BPM/key columns if the vault was still v1 — that is the intended shared migration.

## Rust pin

`rust-toolchain.toml` and CI stay on **1.99.1** for gpui-kit. Do not drop back to 1.89.
