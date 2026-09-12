# Working thesis

Status: provisional. Rewrite this when a better sentence appears.

## One sentence

Muse is a local-first music *operating system*: the place a person takes music in, learns what it is, keeps it honest, prepares it for the contexts they care about, and lives with it — without handing the collection to a vendor database.

## What that is trying to say

Not a DJ app. Not Roon. Not beets with a coat of paint.

A daily environment whose source of truth is:

1. **The files you own**, on disks you control
2. **A local index** that can be rebuilt from those files plus an explicit Muse database for work that files cannot hold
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
- A metadata cloud
- A "smart AI DJ" that builds sets as the headline feature
- An everything-app that also rips CDs, sells tracks, and hosts a community

Those can be later conversations. They should not be the first impression.

## Design tensions we should not paper over

These are the arguments the product will keep having with itself. Better to name them than to "solve" them in a slide.

| Tension | One pole | Other pole |
| --- | --- | --- |
| Truth | Files and tags on disk | Rich app database |
| Identity | MusicBrainz recording | "The tune I play at 1am" |
| Duplicates | One canonical file | Intentional versions |
| Automation | Inbox that cleans itself | Never write a tag I did not see |
| Audience | Stamati's own library | Other DJs / audiophiles |
| Surface | Keyboard-dense power tool | Warm, browsable listening room |
| Scope | Librarian that exports | Player that also manages |
| Platforms | One OS done deeply | Desktop + mobile from day one |

The "right" side of each row is a taste question. See [questions.md](./questions.md).

## A north-star scene (fiction, on purpose)

Sunday. A new pack from Bandcamp and two Beatport purchases are sitting in Inbox. Muse has fingerprinted them, proposed identities, and flagged one as a worse encode of a track already in the library — with cues on the old copy.

You keep the better encode, Muse moves the cues and playlist membership to it, and the loser goes to a quarantine you empty later.

You audition the rest in a listening view that does not look like a booth. One track gets a note: "late-night closer, 4am, don't play early." Another gets an energy and a mix-name you actually trust.

You drop three tracks into a crate for Thursday. Muse can export that crate to Rekordbox later. You do not open Rekordbox today.

That scene is a thought exercise, not a commitment. If it feels wrong, the thesis is wrong.

## First-slice candidates (not a roadmap yet)

When we are ready to prototype, the useful slices are probably one of these, not "build the whole OS":

1. **Inbox → identity → commit.** Quarantine, fingerprint, review, write tags / rename by policy.
2. **Duplicate politics.** Acoustic + metadata match, keeper rules, preserve cues and memberships.
3. **Library health.** Missing files, unanalysed tracks, junk tags, neglected regions.
4. **Listening shell over an honest index.** Fast browse, audition, notes, queues — no decks.
5. **Export adapter.** One outbound path to Rekordbox or M3U, to prove Muse can be a hub.

We should not pick a slice until the questions in the next document have some answers. A beautiful inbox is wasted if the real wound is booth export. A perfect Rekordbox bridge is wasted if the real wound is living with 40,000 poorly identified files.
