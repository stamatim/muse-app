# Functional requirements

Each requirement has an ID, a phase, and a status. See [the docs index](../README.md) for how to change them.

- **Phase:** `now` (first slice: library spine + player/visualizer), `after library` (mix graph, timed sets), `later` (cue/grid, AI, mobile), or `TBD` (phase not settled; see the linked open question).
- **Status:** `Proposed`, `Accepted`, `Implemented`, `Deprecated`. Everything below starts as `Accepted` unless it says otherwise.

Terms: **vault** is the user-picked library root. **Work** is a piece of audio identified by its decoded sound. **Keeper** is the one file of a work that lives in the library. **Receipt** is a store/download id such as a SoundCloud id.

---

## Vault and rooms (FR-1xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-101 | The user can pick a folder as the vault. Muse reopens the same vault on next launch. | now | Accepted |
| FR-102 | Muse creates `inbox`, collection, and `cold storage` folders in the vault if they are missing, and uses them as rooms. | now | Accepted |
| FR-103 | Settings expose the collection path and the DJ-library path. The DJ-library path can be any folder, inside or outside the vault. | now | Implemented |
| FR-104 | Each room (inbox, collection, DJ library, cold storage) has its own view in the app. | now | Accepted |
| FR-105 | Files in cold storage stay listed and accessible in the app. | now | Accepted |
| FR-106 | Each track shows its library state: unprocessed (inbox), processed (collection), or cold storage. | now | Accepted |
| FR-107 | Muse tracks the downstream states "in Rekordbox", "cued", and "in a set". | TBD | Proposed — see OQ-101 |

## Ingest (FR-2xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-201 | The user can paste a URL and Muse downloads it with yt-dlp into `inbox`. | now | Accepted |
| FR-202 | Audio files the user places in `inbox` outside Muse (Finder, Beatport, Hypedit, manual) appear in the inbox view. | now | Accepted — see OQ-201 |
| FR-203 | Muse records each track's acquisition source (SoundCloud via yt-dlp/scdl, Beatport, Hypedit/manual, other). | now | Accepted |
| FR-204 | Muse stores download receipts (e.g. SoundCloud ids) as receipts only. A receipt never decides identity. | now | Accepted |

## Identity, keeper, and cold storage (FR-3xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-301 | Muse computes each file's identity from its decoded audio, on the machine, with no network lookup. | now | Accepted |
| FR-302 | Two files with the same audio are the same work regardless of filename, tags, store, receipt, or container. Test: a wav and an m4a of the same master resolve to one work. | now | Accepted — see OQ-301 |
| FR-303 | Two files with different audio are different works even if they share a filename, tags, or receipt. | now | Accepted |
| FR-304 | A second file of the same work in the **same format** is rejected from the library. | now | Accepted |
| FR-305 | Files of the same work in different formats are one track with exactly one keeper in the library. | now | Accepted |
| FR-306 | The keeper is chosen by comparing quality, metadata, and art, not by format alone ("always keep the wav" is not the rule). | now | Accepted — see OQ-302 |
| FR-307 | The non-keeper is moved to `cold storage`, not deleted. | now | Accepted |
| FR-308 | The user can mark a file unplayable. Once confirmed (FR-309), Muse moves it to the OS Trash (not a permanent delete); it never becomes a working track and is not cold-stored. | now | Implemented |
| FR-309 | Muse asks the user to confirm before sending a file to the Trash. If the user does not confirm, the file stays where it was. | now | Implemented |

## Metadata, tags, and filenames (FR-4xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-401 | Muse reads and writes these embedded tags: Title, Artist, Album Artist, Album, Date, Track Number (optional), Genres (comma-separated), Cover, Remixer, Label. | now | Accepted |
| FR-402 | Album art is stored embedded in the audio file (the Cover tag). | now | Accepted |
| FR-403 | Muse renames files to a filename pattern. The default is `{artist} - {title}`. | now | Accepted |
| FR-404 | The user can change the filename pattern in the app. | TBD | Accepted — see OQ-401 |
| FR-405 | The custom metadata system is empty by default. The user adds, renames, and removes fields in the app. | now | Accepted |
| FR-406 | Custom field values are stored as YAML under `<vault>/.muse/`, keyed by acoustic identity. No YAML or other sidecar is written next to audio files. | now | Accepted — see OQ-402 |
| FR-407 | Hand edits to `.muse/` YAML show up in Muse after a rescan. | now | Accepted |
| FR-408 | A manual metadata UI edits the standard tags and every custom field that exists. | now | Accepted |

## Processed gate (FR-5xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-501 | Each track has an explicit "processed" mark set by the user. | now | Accepted — see OQ-501 |
| FR-502 | Marking a track processed moves its file from `inbox` to the collection folder. | now | Accepted |
| FR-503 | A track that is not marked processed stays in `inbox`. Nothing else (tags, identity, a set, an export) marks it processed. | now | Accepted |

## DJ library (FR-6xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-601 | Each collection track has a built-in DJ-library toggle. | now | Accepted |
| FR-602 | Toggling on **moves** the file into the configured DJ-library folder, including when that folder is outside the vault. No copy is left behind. | now | Implemented |
| FR-603 | Toggling off moves the file back to the collection folder. | now | Accepted — see OQ-601 |
| FR-604 | A DJ-library track is still a collection track in every collection view (DJ library ⊂ collection). | now | Accepted |
| FR-605 | Custom metadata and identity follow the track across DJ-library moves, wherever the DJ-library folder is. Its metadata stays in the vault's `.muse/`; the DJ-library folder contains audio files only. | now | Implemented |
| FR-606 | A track enters the DJ library only through the toggle, never as a side effect of a set or an export. | now | Accepted |

## Player and visualizer (FR-7xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-701 | The user can play, pause, and seek any track in any room, and see what is playing. | now | Accepted |
| FR-702 | Playback runs through native audio, not JS audio. | now | Accepted — see OQ-701 |
| FR-703 | A visualizer (spectrum / waveform, in the spirit of [cliamp](https://www.cliamp.stream/)) reacts to the playing audio. The seek bar can show decoded full-file peaks inside the solid track. | now | Accepted |
| FR-704 | The player is single-track. It offers no A→B mix audition, second deck, or crossfade tooling. | now | Accepted |
| FR-705 | The user can queue tracks (Play Next / Add to Queue), skip previous/next, shuffle, and repeat (off / all / one). One file plays at a time. The rest of the current list (sort/search) is the default remainder. | now | Accepted |
| FR-706 | The player exposes playback speed from 0.5× to 2× in 0.25× steps, with a reset to 1×. The choice persists. Pitch follows the rate (the engine has no time-stretch). | now | Implemented |

## Export (FR-8xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-801 | The user can export a set's sequence as a Rekordbox playlist. | after library | Accepted |
| FR-802 | The user can keep crates and playlists of tracks and export playlists to Rekordbox (Crates parity). | TBD | Accepted — see OQ-801 |
| FR-803 | At USB-export time, Muse can create a lighter encode (e.g. mp3, m4a) from the keeper. | TBD | Accepted — see OQ-802 |
| FR-804 | Created lighter encodes stay on disk as children of their keeper and are reused by later exports. | TBD | Accepted — see OQ-802 |
| FR-805 | Muse never creates a derivative in a higher-fidelity format than its keeper (no wav from m4a). | TBD | Accepted |
| FR-806 | Quality for the room is chosen at export time. Muse does not store a per-track or per-room "good enough" flag. Bitrate may be shown as a signal. | TBD | Accepted |

## Sets and mix graph (FR-9xx)

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| FR-901 | A set records intent first: vibe, crowd, genre palette, energy arc, and length (45 / 60 / 120 min). | after library | Accepted |
| FR-902 | A set has a candidate pile drawn from previous sets, crates, recent arrivals, the user's WIPs, and other artists' unreleased tracks. | after library | Accepted |
| FR-903 | A set has an ordered sequence. Each handoff shows key, genre, BPM, and vocals where that data exists. | after library | Accepted |
| FR-904 | Muse keeps a directed mix graph. An A→B edge does not imply B→A. | after library | Accepted |
| FR-905 | An edge can record how the mix is done (e.g. gradual, sudden fader swap, echo out) and handoff facts such as vocal clash. | after library | Accepted |
| FR-906 | An edge is saved only when the user records a successful decks try. Muse never stores "A→B does not work". | after library | Accepted |
| FR-907 | Picking a seed track shows its known next tracks, plus lenses such as similar genre and in key. | after library | Accepted |
| FR-908 | Energy and phrasing are stored only after the user judges them. Muse does not infer them. | after library | Accepted |
| FR-951 | Hot cues and grid analysis in Muse. | later | Proposed |
| FR-952 | Optional AI assistance for tasks. The app works fully without it. | later | Proposed |
| FR-953 | Mobile app built with Expo. | later | Proposed |

---

## Open questions

Unresolved. Do not implement a guess; answer the question, update the requirement, and bump its status.

| ID | Question | Affects |
| --- | --- | --- |
| OQ-101 | How does Muse learn a track is "in Rekordbox" or "cued" (user mark, reading Rekordbox data, or not tracked)? Which phase? | FR-107 |
| OQ-201 | Must files dropped into `inbox` appear live (folder watching), or is a manual rescan acceptable? | FR-202 |
| OQ-301 | What match tolerance counts as "same audio" across lossy and lossless encodes, and how are near-misses (different master, edit, clipping) surfaced? | FR-302, FR-303 |
| OQ-302 | Does Muse pick the keeper automatically, suggest one for the user to confirm, or always ask? | FR-306 |
| OQ-401 | Is the configurable filename pattern part of the first slice or later? (The build plan says "configurable later".) | FR-404 |
| OQ-402 | `.muse/` file layout: one YAML file per identity, one file per field, or one file for the vault? How is the schema itself stored? | FR-406 |
| OQ-501 | Does marking processed require anything first (e.g. identity resolved, required tags filled)? Can a track be un-processed, and does that move it back to `inbox`? | FR-501, FR-502 |
| OQ-601 | When toggled off, does the file return to its previous collection subfolder or to the collection root? | FR-603 |
| OQ-701 | What does "hi-fi" require beyond native playback: bit-perfect output, sample-rate switching, exclusive device access? | FR-702 |
| OQ-801 | Crates and playlist export is a Crates job Muse must replace. Does it ship with the library (now) or with sets (after library)? | FR-802 |
| OQ-802 | Do lighter derivatives and USB export belong to the first slice, to set building, or to a separate phase? Where on disk do derivatives live? | FR-803–FR-806 |
