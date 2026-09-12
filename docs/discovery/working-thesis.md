# Working thesis

Status: provisional. Rewrite this when a better sentence appears.

## One sentence

Muse is a local-first music *operating system* that **replaces Crates**: the place a person takes music in, learns what it is, keeps it honest, prepares it for the contexts they care about, and lives with it — without handing the collection to a vendor database.

## What Stamati has confirmed so far

The jobs that currently hurt, in his order:

1. Source high-quality files
2. Organize the files on disk
3. Keep metadata and album data accurate
4. Keep filenames consistent
5. Build setlists that work live

That is a pipeline, not a booth app. The confirmed path is:

**SoundCloud (`scdl` ≈ m4a, or Hypedit/manual ≈ mp3/wav) / Beatport → Crates Inbox → manual metadata → processed → Collection or DJ Library → Rekordbox (analyze, grid, cues, playlists).** `scdl --archive` is the SoundCloud-only duplicate ledger.

Rekordbox owns performance prep. **Crates is the current workshop and the product to replace.**

Keep from Crates: crates of tracks, playlists, export playlists to Rekordbox.

Add / do better: an explicit **processed** state; a UI that is fast, reliable, simple, and hand-crafted; **set creation from a 10k+ library** via a **directed mix graph** (known A→B plus technique: gradual, fader swap, echo out, …) so a seed track offers next options (known transition, same genre, in key); **yt-dlp**; **optional AI**; a **cliamp-like visualizer**.

Picard / MusicBrainz is a rejected path: coverage is too thin for the music he plays. Do not build "Picard, but ours."

Current ledger: `scdl --archive` (SoundCloud ids in a txt file). Beatport cannot write that file.

Desired identity: **same waveform = same track**, across stores, names, and formats. Store ids are aliases. Filenames are not identity.

When two files match, compare and keep the better one by **quality + metadata + art**. The keeper stays in the library. The loser is **demoted to cold storage**, not deleted — still reachable later.

USB needs a lighter file sometimes (`mp3`/`m4a` for space and older players). If the library only has wav, **create the lighter file and keep it on disk**. Do not go hunt another download. Do not invent a wav from an m4a.

Quality is **fitness for the speaker system you will play**, as a precaution — he has not had a file fail on a bigger PA. Bedroom / small venue / club / festival are size proxies. Bitrate is a possible signal, not a rule.

The quality pain he already has: some **SoundCloud** files sound bad, and format may be the wrong explanation. If it sounds **unplayable**, it is not used and is **probably deleted**. That is a different exit from cold storage (which keeps waveform-match losers).

## What that is trying to say

Not a DJ app. Not Roon. Not beets with a coat of paint.

A daily environment whose source of truth is:

1. **The files you own**, on disks you control
2. **A local index** that can be rebuilt from those files plus an explicit Muse database for work that files cannot hold (processed, ledger, energy, phrasing, **directed mix edges + technique**)
3. **Optional** network services (MusicBrainz, Discogs, cover art, later sync) that enrich but never own the library

```mermaid
flowchart TB
  Files["Audio files on disk"]
  Index["Local Muse index"]
  Work["Muse-owned work:<br/>cues, crates, notes, policy, history"]
  Exports["Exports / adapters:<br/>Rekordbox, Serato, M3U, USB"]

  Files <--> Index
  Index <--> Work
  Work --> Exports
```

Files remain readable if Muse disappears. Muse-owned work should be exportable and boring to back up.

## Why this might deserve to exist

The market already spent years proving the pieces:

- DJs will pay for a hub above Rekordbox (Lexicon)
- Collectors will endure a hostile CLI to get identity right (beets)
- Listeners will pay a subscription to feel their library (Roon)
- Everyone hates conversion, missing files, and tag wars

The missing shape is a *home* that respects all three clocks — years, weeks, tonight — and stays local-first.

## What Muse is not, until proven otherwise

- A replacement for CDJs or Serato on Saturday night
- A companion that leaves him living in Crates forever
- A metadata cloud
- A "smart AI DJ" that builds sets as the headline feature (optional AI for tasks is wanted; it is not the product)
- An everything-app that also rips CDs, sells tracks, and hosts a community

Those can be later conversations. They should not be the first impression.

## Design tensions we should not paper over

These are the arguments the product will keep having with itself. Better to name them than to "solve" them in a slide.

| Tension | One pole | Other pole |
| --- | --- | --- |
| Truth | Files and tags on disk | Rich app database |
| Identity | Waveform / acoustic match | Store id, filename, or MusicBrainz |
| Duplicates | One library keeper; loser in cold storage | Several active encodes in the library |
| Delivery | Play the library file | Persist a downward transcode for USB / old players |
| Quality | One global "good file" bar | Fitness for bedroom / small / club / festival |
| Automation | Inbox that cleans itself | Never write a tag I did not see |
| AI | Optional help on tasks | Forced lookup / auto-write |
| Audience | Stamati's own library | Other DJs / audiophiles |
| Surface | Hand-crafted, simple, delightful | Crowded utility / generic Electron |
| Scope | Librarian that exports | Player that also manages |
| Platforms | One OS done deeply | Desktop + mobile from day one |

The "right" side of each row is a taste question. See [questions.md](./questions.md).

## A north-star scene (fiction, on purpose)

Sunday. A new pack from Bandcamp and two Beatport purchases are sitting in Inbox. Muse has fingerprinted them, proposed identities, and flagged one as a worse encode of a track already in the library — with cues on the old copy.

You keep the better encode, Muse moves the cues and playlist membership to it, and the loser goes to a quarantine you empty later.

You audition the rest in a listening view that does not look like a booth. One track gets a note: "late-night closer, 4am, don't play early." Another gets an energy and a mix-name you actually trust.

You drop three tracks into a crate for Thursday. They are now eligible for Rekordbox, where grids and cues still happen.

That scene is a thought exercise, not a commitment. If it feels wrong, the thesis is wrong. The current evidence says Rekordbox stays in the week; Muse should not pretend the booth work disappears.

## First-slice candidates (not a roadmap yet)

When we are ready to prototype, the useful slices now look more like this — still not a roadmap:

1. **The processed gate.** An explicit processed mark — Crates does not have this. Metadata, art, filename, then yes/no.
2. **yt-dlp in the app.** Acquisition without leaving for `scdl` in a terminal — still local, still archive-aware.
3. **Directed mix graph + timed sets.** Remember **A→B** (directed) and **how** (gradual, fader swap, echo out, …). Seed a set from track 1; next options = known edges, key, genre. Also remember energy / phrasing / clash after he decides. Never invent the edges.
4. **Match review + cold storage.** When waveforms collide, compare quality / tags / art, keep one file in the library, demote the loser to cold storage.
5. **USB derivatives.** If the keeper is wav and the stick needs `mp3`/`m4a`, transcode downward and **keep the result on disk**. Never promote m4a to wav.
6. **Quality fitness.** Precautionary speaker-scale flags. If it sounds unplayable, it never becomes a working track and is probably deleted. Do not treat the container as the cause.
7. **Handoff to Rekordbox.** Crates, playlists, and playlist export stay. Import after honesty.
8. **Visualizer.** cliamp-like delight. Not the first librarian slice.

Set construction is no longer a leftover. At his scale it *is* large-library management.

Cues and grids are confirmed craft. They are not the first Muse surface unless the pre-Rekordbox gate is already trustworthy.
