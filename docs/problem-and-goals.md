# Problem statement and goals

Status: **Accepted**, narrowed by [ADR-0016](./decisions/0016-v1-is-the-processing-pipeline.md): v1 is the processing pipeline only. Where this file and ADR-0016 to ADR-0020 disagree, the ADRs win.

## Problem

A working DJ with a 10,000+ track library loses the plot. They cannot keep track of what they have, and they cannot find the next piece of a 45, 60, or 120 minute set. Managing a large library and building a good live set are the same job.

Today that job is split across tools, and none of them owns the whole local chain:

**acquire → identify → keep honest (tags, art, filename) → mark processed → place on disk → listen → curate a timed set → export to Rekordbox**

- **Crates** holds rooms, crates, and playlists, but has no real "processed" mark (Inbox vs Collection is a workaround) and does not meet the UI bar.
- **Rekordbox** is the booth: analyze, grid, hot cues, the night itself. It is not a librarian for the pipeline before import.
- **Picard / MusicBrainz** has the right idea (honest metadata) and the wrong catalog. SoundCloud and DJ-tool downloads are mostly not in it.
- **Nothing** remembers ear calls made during prep: which A→B handoffs work on decks, how they are mixed, which vocals clash.

The user's struggles, in the order the week actually goes:

1. Sourcing high-quality audio files
2. Organizing local files
3. Accurate metadata and album art
4. Consistent filenames
5. Creating setlists/playlists that work for live sets

## What Muse is

Muse is **the workshop before the booth**: a local-first desktop app that takes music from download to a playable, honest library, plays it hi-fi with a visualizer, and later helps build timed live sets.

It is **Obsidian for music files**. The user picks a folder (the vault) and owns the files. Folders and files are the source of truth. Copy the folder and the library comes with you. Muse is the editor and librarian, not a sealed database.

Muse **replaces Crates**. It does **not** replace Rekordbox.

## Who it is for

**First customer:** a local DJ and audiophile who plays frequent shows. Primary pain is organizing and managing the library.

Broader audiences (DJs, audiophiles, power users) are real, but year one is shaped around this person's Crates replacement, not a generic music manager.

## Release path

1. **Private tool** for the first customer.
2. **A couple of DJ friends** get a Mac `.dmg` to try it and give feedback.
3. **Public release later**, with monetization once it feels ready.

Year one is not designed around a store, accounts, or a general audience.

## Goals

| # | Goal | Phase |
| --- | --- | --- |
| G1 | Keep a 10,000+ track library honest on disk: one keeper per work, correct tags and art, consistent filenames, an explicit processed gate. | now |
| G2 | Make the library's rooms first-class: inbox, collection, DJ library (a subset of collection), cold storage. | now |
| G3 | Acquire in-app with yt-dlp and identify tracks by their audio, not by filename or store id. | now |
| G4 | Hi-fi native playback with a cliamp-style visualizer. | now |
| G5 | Meet the UI bar: performant, reliable, beautiful, delightful, simple. A feature-complete Muse that still feels like Crates fails. | now |
| G6 | Remember what the user learns in prep (a directed mix graph) and build timed sets from intent, a candidate pile, and a sequence. | after library |
| G7 | Export sets and playlists to Rekordbox. | after library (see [OQ-801](./requirements/functional.md#open-questions)) |
| G8 | Cue and grid analysis in Muse. | later |

Phases:

- **now** — first slice: library spine plus hi-fi player and visualizer.
- **after library** — once library management is solid: mix graph and timed sets.
- **later** — cue/grid in Muse, optional AI tasks, Expo mobile app, public release and monetization.

## Non-goals and out of scope

- **Replacing Rekordbox.** Analyze, grid, hot/memory cues, and performance stay in Rekordbox until the "later" phase.
- **Mix audition in Muse.** Trying A→B happens in Rekordbox and on decks, not in Muse's player.
- **Rebuilding Picard.** No MusicBrainz lookup, no fingerprint-plus-catalog identity.
- **Recording failed mixes.** Muse stores only successful A→B edges.
- **Per-room quality flags.** The user judges "good enough for this room" at USB-export time; Muse does not store it per track.
- **Upscaling.** Muse never creates a wav from a lossy file.
- **Sidecar files next to audio.** Custom metadata lives in `.muse/`, not beside each file.
- **Electron or a webview.**
- **Windows.**
- **Accounts, a store, or a hosted backend** in year one.
- **Homebrew or auto-update** for v1.
- **AI as the spine.** Optional AI for tasks is desired later; the product must work without it.

## Sources

Derived from the settled Project product context, architecture, and build plan. The discovery draft ([#1](https://github.com/stamatim/muse-app/pull/1), closed) is history, not spec; where it conflicts with this file, this file wins.
