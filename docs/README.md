# Muse docs

> **v1 is the processing pipeline ([ADR-0016](./decisions/0016-v1-is-the-processing-pipeline.md)).** The v1 requirements are in the spec, [#54](https://github.com/stamatim/muse-app/issues/54). The `FR`/`NFR` tables below were written for the earlier app; where they conflict with #54 or ADR-0016 to ADR-0022, those win.

Source-controlled requirements for Muse. When code and these docs disagree, fix one of them in the same PR.

| Doc | What it holds |
| --- | --- |
| [playback.md](./playback.md) | Player engine behaviour (set aside with the player, ADR-0016) |
| [problem-and-goals.md](./problem-and-goals.md) | The problem, who Muse is for, release path, goals, and what is out of scope |
| [requirements/functional.md](./requirements/functional.md) | `FR-xxx`: what Muse does, grouped by area and tagged by phase |
| [requirements/non-functional.md](./requirements/non-functional.md) | `NFR-xxx`: performance, memory, reliability, portability, platforms, UI bar, packaging |
| [decisions/](./decisions/) | `ADR-xxxx`: one record per locked design decision |

Open questions (`OQ-xxx`, `OQ-Nxxx`) sit at the bottom of each requirements file.

## Decisions

| ADR | Decision |
| --- | --- |
| [ADR-0001](./decisions/0001-desktop-app-on-gpuix-gpui.md) | Desktop app on gpuix / gpui (superseded by ADR-0017) |
| [ADR-0002](./decisions/0002-effect-domain-react-ui-only.md) | Effect owns the library domain; React is UI only |
| [ADR-0003](./decisions/0003-native-rust-audio.md) | Native Rust audio |
| [ADR-0004](./decisions/0004-native-rust-waveform-identity.md) | Native Rust waveform identity, local only |
| [ADR-0005](./decisions/0005-folders-are-source-of-truth.md) | Folders are the source of truth |
| [ADR-0006](./decisions/0006-sqlite-rebuildable-cache.md) | SQLite is a rebuildable cache |
| [ADR-0007](./decisions/0007-muse-dir-identity-keyed-yaml.md) | Custom metadata in `.muse/` as identity-keyed YAML |
| [ADR-0008](./decisions/0008-standard-embedded-tags.md) | Standard embedded tags |
| [ADR-0009](./decisions/0009-filename-pattern.md) | Filename pattern, default `{artist} - {title}` |
| [ADR-0010](./decisions/0010-dj-toggle-moves-the-file.md) | DJ-library toggle moves the file |
| [ADR-0011](./decisions/0011-keeper-cold-storage-delete.md) | One keeper; losers to cold storage; unplayable to the Trash |
| [ADR-0012](./decisions/0012-rekordbox-stays-the-booth.md) | Rekordbox stays the booth |
| [ADR-0013](./decisions/0013-platforms-macos-first-linux-no-windows.md) | macOS first, Linux target, no Windows |
| [ADR-0014](./decisions/0014-private-dmg-packaging.md) | Private `.dmg` packaging (unsigned first, signed later) |
| [ADR-0015](./decisions/0015-dj-library-folder-outside-vault.md) | DJ-library folder can sit outside the vault |
| [ADR-0016](./decisions/0016-v1-is-the-processing-pipeline.md) | v1 is the processing pipeline only |
| [ADR-0017](./decisions/0017-electrobun-shell-effect-everywhere.md) | Electrobun shell, Effect everywhere |
| [ADR-0018](./decisions/0018-rust-only-behind-napi.md) | Rust only where TypeScript can't do the job |
| [ADR-0019](./decisions/0019-quiet-craft-design-system.md) | The UI follows Quiet Craft |
| [ADR-0020](./decisions/0020-synced-vault-single-writer.md) | Synced vault, single Writer |
| [ADR-0021](./decisions/0021-beatport-through-the-users-login.md) | Beatport through the user's own login, beside the file |
| [ADR-0022](./decisions/0022-spotify-through-the-users-own-app.md) | Spotify through the user's own app, before Beatport |

## Phases

- **now** — library spine plus hi-fi player and visualizer
- **after library** — mix graph and timed sets
- **later** — cue/grid in Muse, optional AI, Expo mobile, public release
- **TBD** — not settled; the requirement links an open question

## Changing requirements

Requirements change through PRs, like code.

1. **Edit in place.** Change the requirement text in its row. Keep it short and testable: one behavior a reviewer can check.
2. **Bump the status.**
   - `Proposed` — suggested, not agreed
   - `Accepted` — agreed; build to it
   - `Implemented` — shipped and covered by a test or a manual check
   - `Deprecated` — no longer wanted; keep the row and say what replaced it
3. **Never reuse or renumber IDs.** New requirements take the next free number in their area. Removed ones stay as `Deprecated`.
4. **Resolve open questions by editing the requirement.** Update the affected rows, then delete the question row (or mark it answered with a pointer).
5. **Change a decision with a new ADR.** Do not rewrite an accepted ADR's decision. Add a new ADR, and set the old one's status to `Superseded by ADR-xxxx`.
6. **Reference IDs in PRs.** PR descriptions list the IDs they implement or change, e.g. `Implements FR-601, FR-602. Changes NFR-402.` A PR that changes behavior without an ID either adds the requirement or explains why none applies.

## History

The discovery draft ([#1](https://github.com/stamatim/muse-app/pull/1), closed) is interview history, not spec. Where it conflicts with these docs, these docs win.
