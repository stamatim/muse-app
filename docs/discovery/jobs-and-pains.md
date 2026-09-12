# Jobs and pains

Features are downstream of jobs. This document lists the jobs a serious music person actually hires software for, and the pains that show up when the job is split across five apps.

Stamati's felt order, 2026-09-12: **source quality files → organize files → accurate metadata/album → consistent filenames → live setlists.**

Confirmed path: **SoundCloud (`scdl` ≈ m4a, Hypedit/manual ≈ mp3/wav) / Beatport → Crates Inbox → manual metadata → processed → Collection or DJ Library → Rekordbox (analyze, grid, cues, playlists).** Rekordbox is the booth. Crates is the current workshop **and the product Muse should replace**.

Keep from Crates: crates, playlists, Rekordbox playlist export. Crates has **no processed flag** (Inbox vs Collection is the workaround). Named gaps: **timed set curation from 10k+ tracks**. Actual method: vibe + crowd → genre/energy arc → hunt previous sets, crates, recent, WIPs, unreleased → order and plan mixes, in key. Duration 45 / 60 / 120. **Breaks at sequence:** whether a seat sounds right, and how A mixes into B. Handoff constraints: **key, energy, genre, BPM, vocals, phrasing** — all of them. Trusted track data: key, genre, BPM. Ear / pairwise: energy, phrasing, vocal clash (A vs B). Those judgments are not written down today; Muse should **remember them once he decides**, including a **directed graph** of known-good transitions plus **mix technique** (gradual, fader swap, echo out, …). Picking song 1 should surface next options. Edges are usually learned **while prepping**. Also: in-app **yt-dlp**, **optional AI**, a **cliamp-like visualizer**. "Large library" means lost-in-the-collection when building a set, not a slow grid. UI bar: performant, reliable, beautiful, delightful, simple — senior-design-engineer craft. Picard was abandoned (clunky; MusicBrainz misses his catalog).

The live ledger is `scdl --archive` (SoundCloud ids in a txt file). Beatport purchases cannot be added. Desired identity: **same waveform = same track**, regardless of store, filename, or format.

Matched files are compared; a keeper is chosen by quality, metadata, and art. The keeper stays in the library. The loser is demoted to **cold storage**, not deleted. If only wav exists and the stick needs something lighter, **create** `mp3`/`m4a` and **keep it on disk**. Never treat m4a→wav as a quality upgrade. Quality means **clarity on the speaker system you will play** (precautionary; no PA-scale failure yet). Some SoundCloud files already sound bad for reasons that may not be the format. If a file sounds **unplayable**, it is not used and is **probably deleted**. Waveform-match losers still go to cold storage.

The sections below still describe the wider job space; his path is the filter we should keep returning to.

## Jobs to be done

### Keep the collection trustworthy

When a track appears in a search, the user needs to believe it will play, that it is the version they think it is, and that the metadata will not lie in front of other people.

Pains today:

- Missing files that still appear in playlists
- Fake 320s and silent quality downgrades
- Artist / title / mix-name drift across stores
- Two databases disagree about the same file

### Take new music in without poisoning the library

New files should land in a holding area, get identified, and only then join the collection.

Pains today:

- Downloads dump into a folder and stay there for years
- DJ apps import first and ask questions never
- Cleanup happens in a different tool than listening, so it never becomes a habit

### Know what a file *is*

Not "filename looks like this," but: which recording, which mix, which edition, which master.

Pains today:

- Radio edit vs extended vs club mix vs bootleg treated as one song or as unrelated files
- Classical, jazz, live, and DJ tools all model "album" differently
- Fingerprinting and MusicBrainz are powerful and socially isolated from DJ land

### Find the next track in the right context

The next track is a different object depending on the moment:

- On the couch: "what should I hear next that I will love"
- In the studio: "what continues this energy and key"
- Before a gig: "what is actually ready"

Pains today:

- Search is keyword-over-dirty-tags
- Smart playlists exist, but the fields they need are inconsistent
- Discovery engines (Roon, streaming) are disconnected from crate logic

### Prepare work that survives contact with hardware

Cues, grids, comments, colors, and playlists must survive a USB, a new laptop, a vendor switch, and a crashed database.

Pains today:

- Performance metadata lives in proprietary DBs
- Conversion silently drops cue colors, extra hot cues, or grids
- Relinks are a seasonal emergency
- OneLibrary did not end this; it created another faction

### Listen at the quality the files deserve

Bit depth, sample rate, ReplayGain vs "make it loud," exclusive device access, and not resampling by accident.

Pains today:

- Librarian tools treat playback as a preview widget
- Audiophile players treat the library as already solved
- DJ apps color the whole experience around decks

### Understand the library as a living system

A 20,000-track collection is not a list. It has neglected regions, overplayed regions, unlabeled eras, and tracks that were never actually learned.

Pains today:

- Library Dojo had to exist just to answer "what should I review this week?"
- Play counts are split across apps and therefore meaningless
- Collectors cannot see "editions I own" the way DJs cannot see "tracks I can actually play"

## The structural pains (not feature requests)

These keep showing up regardless of vendor:

1. **No single source of truth.** Files, tags, DJ databases, and listener databases all claim ownership. They overwrite each other.
2. **Identity is underspecified.** Filename, tag, audio hash, MusicBrainz ID, Beatport ID, and "the tune I mean" are different objects.
3. **Duplicates are political.** Deleting the "wrong" copy can destroy cues, playlists, and the higher-quality master.
4. **Intake is not a product surface.** It is a folder named `Downloads`.
5. **Portability is sold as conversion.** Conversion is a lossy export, not a home.
6. **Taste is missing.** Most tools are either sterile utilities or booth consoles. Very few feel like a place a person wants to spend Sunday afternoon.
7. **Local-first is rare at the top of the market.** The most beloved listening experience (Roon) is the one that least belongs to you.

## A useful split: three clocks

Serious users run three clocks at once. Products usually honor only one.

```mermaid
flowchart TB
  subgraph Slow["Slow clock — years"]
    A["Identity, tags, folder policy, backups"]
  end
  subgraph Medium["Medium clock — weeks"]
    B["Inbox, analysis, cues, crates, set drafts"]
  end
  subgraph Fast["Fast clock — tonight"]
    C["Search, audition, play, export"]
  end
  A --> B --> C
```

- **Slow clock:** get the collection right forever. beets / Picard / MusicBee.
- **Medium clock:** make this month's music playable. Lexicon / Mixed In Key / Rekordbox export mode.
- **Fast clock:** hear something or play something now. Roon / Serato / a hardware deck.

If Muse only wins the fast clock, it is another player. If it only wins the slow clock, it is another librarian. The interesting product is the one that makes the slow clock feel like part of listening, and the medium clock feel like part of collecting.

## Anti-jobs (things Muse might refuse)

Write these down early so the app does not become a platform:

- Being the live performance environment (decks, stems, DVS, booth UI)
- Being a streaming-first service with a local folder attached
- Being a social network for DJs
- Being a cloud locker that happens to play files
- Auto-rewriting tags with no review when the user is a control freak
- Pretending one metadata ontology fits techno, classical, and Grateful Dead tapers

Which of these are true anti-goals is still an open question. See [questions.md](./questions.md).
