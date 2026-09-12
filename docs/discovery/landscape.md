# Landscape: what already exists

The music-software world looks crowded until you sort it by *job*. Almost every mature product is excellent at one job and clumsy at the others. Power users end up running a toolchain, not an app.

```mermaid
flowchart LR
  subgraph Acquire["Acquire"]
    Stores["Beatport / Bandcamp / Qobuz"]
    Soulseek["Soulseek / rip / archive"]
    Stream["Streaming favorites"]
  end

  subgraph Identity["Identify & clean"]
    Beets["beets / Picard"]
    MusicBee["MusicBee / Mp3tag"]
    Graffiti["Graffiti / LexiTag / PMDA"]
  end

  subgraph Listen["Listen"]
    Roon["Roon / Audirvana"]
    Foobar["foobar2000 / Swinsian"]
    Navidrome["Navidrome / Plexamp"]
  end

  subgraph Prepare["Prepare to play out"]
    MIK["Mixed In Key"]
    Lexicon["Lexicon / MLD / Dupes"]
    Dojo["Library Dojo / SetFlow"]
  end

  subgraph Perform["Perform"]
    Rekordbox["Rekordbox"]
    Serato["Serato"]
    Engine["Engine DJ"]
    Mixxx["Mixxx / Traktor / VDJ"]
  end

  Acquire --> Identity
  Identity --> Listen
  Identity --> Prepare
  Prepare --> Perform
```

That chain is the real product. Nobody owns the whole chain locally, privately, and well.

## Four tribes

### 1. Performance booth

Rekordbox, Serato DJ, Engine DJ, Traktor, VirtualDJ, Mixxx, djay.

These apps exist so a track can be mixed under pressure. They own beatgrids, hot cues, loops, USB/SD export, and hardware lock-in. Their libraries are databases of *performance state*, not catalogs of *recordings*.

What they do well:

- Analysis for tempo, grid, and phrasing
- Crate / playlist mental models DJs already have
- Export to the gear that is actually in the room

Where they fail:

- Tagging, identity, and file hygiene are afterthoughts
- Relocating a drive can orphan years of cues
- Each app is a silo. Cues, colors, and grids do not travel cleanly
- Streaming tracks and local files are mixed together until the booth is the first place a missing file is discovered

2026 made the silo problem worse, not better. AlphaTheta / Algoriddim / Native Instruments launched OneLibrary. inMusic then bought Native Instruments, putting Traktor next to Engine DJ. Serato and Engine are still outside OneLibrary. The alliances can flip in a quarter. Building a life on one vendor database is now an explicit risk.

### 2. DJ library hubs

Lexicon, Mixed In Key, Music Library Doctor, Library Dojo, SetFlow, Dupes, plus a long tail of one-job utilities.

These products exist because tribe 1 is a bad librarian. They sit *on top of* Rekordbox / Serato / Engine and sell conversion, cleanup, analysis, or set-building.

| Product | Job | Limit |
| --- | --- | --- |
| Lexicon | Canonical DJ library + convert/sync to every major app | DJ-shaped. Weak as a collector or listener app |
| Mixed In Key | Key, energy, BPM, cue templates | Analysis plugin, not a home |
| Music Library Doctor | Direct DB repair, playlist convert, fake-320 / acoustic dupes | Repair kit, not a daily environment |
| Library Dojo | Rekordbox review: what is playable vs neglected | Rekordbox XML only; it tells you what to do, you still do it elsewhere |
| SetFlow | Harmonic set generation from an existing library | Assumes the library is already trustworthy |
| Dupes | Serato-only duplicate cleanup | One app, one job |

The honest read: this tribe proves there is demand for a *system of record above the booth apps*. It also proves the market has been willing to buy that as a Swiss Army knife, not as a beautiful daily driver.

**Closest current home, and the product to replace: [Crates](https://crates.app).** Stamati already lives here. Inbox holds unprocessed files; he tags each song by hand; processed tracks go to Collection or DJ Library; then Rekordbox. Crates also advertises Discogs/Bandcamp lookup, rename, USB convert, an Archive crate, and local-first storage. His verdict: **slow, awful UI, not intuitive, buggy.** It has **no processed mark**. Keep: crates, playlists, Rekordbox playlist export. Add: timed set curation from 10k+ tracks, yt-dlp downloads, optional AI, a cliamp-like visualizer. SetFlow-class tools already generate harmonic sets; they are sidecars, not a Crates replacement. Picard was tried and abandoned: admirable idea, clunky, and **MusicBrainz often has no entry** for the music he actually plays. Any Muse auto-tag that assumes MusicBrainz will repeat that failure.

### 3. Collectors and tag obsessives

beets, MusicBrainz Picard, MusicBee, foobar2000-as-librarian, Mp3tag, Kid3, Yate, SongKong, bliss, Graffiti, LexiTag, PMDA.

These people care whether a file is the right *recording*, on the right *edition*, with honest tags, artwork, ReplayGain, and a folder layout that will still make sense in ten years.

What they do well:

- MusicBrainz / Discogs identity
- Acoustic fingerprints when tags are lies
- Policy-driven rename and import (beets especially)
- Batch surgery on huge libraries (MusicBee, Mp3tag)

Where they fail:

- No first-class idea of a cue, a crate, a version-for-the-floor, or a USB
- CLI or specialist-UI gravity. beets is beloved and hostile
- DJ software later rewrites or corrupts the tags they just perfected
- "Duplicate" means same MusicBrainz recording, not "keep the extended mix and the radio edit, merge the two identical 320s, and preserve cues on the keeper"

### 4. Audiophile listeners

Roon, Audirvana, JRiver, foobar2000, Swinsian, HQPlayer, plus self-hosted players like Navidrome and Plexamp.

Roon is the taste reference for discovery: it makes a local library *feel* like a living catalog. It is also the anti-pattern for this project in important ways: subscription, cloud-assisted metadata, weak file organization, no DJ semantics, and a library that is a listening graph rather than a file-truth system.

Audirvana and HQPlayer optimize the playback chain (exclusive mode, upsampling, DSD). Swinsian is "iTunes, still loved, still local." MusicBee sits on the border of tribes 3 and 4. Navidrome / Plexamp assume you already cleaned the library somewhere else.

What they do well:

- Listening as a first-class activity
- Edition / credits / related-album gravity (Roon)
- Bit-perfect or highly controlled output

Where they fail:

- They do not protect you from a dirty disk
- They do not prepare you to play out
- The best one (Roon) is the least local-first

## The quiet fifth tribe: acquisition

Beatport, Bandcamp, Traxsource, Qobuz, Soulseek, rip pipelines, Lidarr, yt-dlp wrappers. Almost every library horror story starts here: inbox folders, inconsistent filenames, fake bitrate, no tags, three copies of the same tune from three stores.

Very few "library apps" take intake seriously as a *pipeline with a quarantine*. The ones that do (beets import, Graffiti's review queue, some DJ inbox-crate advice) treat it as a specialist ritual.

## Capability matrix

Ratings are directional, not a review score. `●` strong, `◐` partial, `○` weak or absent.

| Capability | Rekordbox / Serato | Lexicon | Mixed In Key | beets / Picard | MusicBee | Roon | Navidrome |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Local files as home | ◐ | ● | ● | ● | ● | ◐ | ● |
| Works fully offline | ◐ | ● | ● | ● | ● | ○ | ● |
| Recording identity | ○ | ○ | ○ | ● | ◐ | ● | ◐ |
| Honest audio quality | ○ | ○ | ○ | ◐ | ◐ | ◐ | ○ |
| Batch tag / rename policy | ○ | ◐ | ○ | ● | ● | ○ | ○ |
| Duplicate merge without losing work | ○ | ● | ○ | ◐ | ◐ | ○ | ○ |
| Cues / grids / energy | ● | ● | ● | ○ | ○ | ○ | ○ |
| Export to booth gear | ● | ● | ◐ | ○ | ○ | ○ | ○ |
| Cross-app portability | ○ | ● | ◐ | ○ | ○ | ○ | ○ |
| Listening / discovery | ○ | ○ | ○ | ○ | ◐ | ● | ● |
| Intake quarantine | ○ | ○ | ○ | ● | ◐ | ○ | ○ |
| Intuitive daily UI | ◐ | ◐ | ◐ | ○ | ◐ | ● | ● |

# What this implies

There is no current product that is simultaneously:

1. **Local-first** — the machine works if the network does not
2. **File-honest** — disk layout and tags are not a black box
3. **Identity-aware** — it knows *which recording* a file is
4. **DJ-aware** — cues, versions, energy, crates are real objects
5. **A pleasure to live in** — not a converter, not a terminal, not a booth app you open on a Tuesday

Lexicon is the closest DJ answer. beets is the closest collector answer. Roon is the closest listener answer. Muse, if it deserves to exist, is the thing that makes those three answers feel like one environment without inheriting their lock-in.

That is a hypothesis, not a conclusion. The landscape can be read another way: the market is fragmented because the jobs are incompatible, and a unified app would be worse at all of them. The next documents exist to test that.
