# Interview notes

Answers from Stamati, captured in order. Paraphrase is marked; quotes stay close to the original.

Process: one question at a time.

## 2026-09-12 — Who you are, and what hurts

**Asked:** What is your real relationship to music, and which jobs hurt when the software is bad?

**Answer:** Local DJ and audiophile who plays frequent shows.

Primary struggles, in the order given:

1. Sourcing high-quality audio files
2. Organizing local music files
3. Ensuring metadata and album data stay up to date and accurate
4. Ensuring file name formats are consistent
5. Creating setlists / playlists that work well for live sets

**What this changes:**

- The felt product is a *pipeline*: acquire well → file honestly → tag honestly → name consistently → build a set.
- Acquisition is not a side quest. It is the first struggle.
- Album-accurate metadata and filename policy are first-class, not chores after the booth.
- Live-set construction is the destination job.
- Bit-perfect listening was not named as a struggle, even though "audiophile" is part of the identity. Quality is showing up as *file sourcing*, not as a playback-chain problem.

## 2026-09-12 — Path from download to set

**Asked:** When a track you want to play out first arrives, what is the actual path until it is in a live setlist?

**Answer:**

Sources: SoundCloud or Beatport.

Then, before Rekordbox:

1. Fix metadata and make sure album art exists
2. Rename to a consistent filename format
3. Decide whether the file is **processed**
4. Move the processed file to the right place on disk
5. Keep a **record of the track** so it is not imported again, unless the new copy is a different format (`wav`, `mp3`, or `m4a`)

Then, in Rekordbox:

6. Import
7. Analyze
8. Fix the grid if needed
9. Set hot cues and memory cues
10. Add the track to playlists

**What this changes:**

- Rekordbox is the booth and the cue/grid workshop. It is not the librarian.
- **Processed** is a real state, not a vibe. A file may not enter Rekordbox until it passes.
- Muse's obvious seam is everything *before* import: metadata, art, filename, location, processed flag, duplicate record.
- Cues and grids *are* part of the craft. They happen after the file is already considered honest.
- Duplicates are not "one file forever." Same work in `wav` / `mp3` / `m4a` is allowed; same work in the same format is not.
- SoundCloud as a source makes quality-at-intake sharper. Beatport is cleaner; SoundCloud is not.

```mermaid
flowchart LR
  Src["SoundCloud / Beatport"] --> Meta["Metadata + art"]
  Meta --> Name["Consistent filename"]
  Name --> Gate{"Processed?"}
  Gate -->|no| Meta
  Gate -->|yes| Disk["Move to library location"]
  Disk --> Ledger["Record the track"]
  Ledger --> RB["Import to Rekordbox"]
  RB --> Prep["Analyze / grid / cues"]
  Prep --> Lists["Playlists / sets"]
```

## Next question

How do you keep the record that stops duplicates — what is it, and what makes two files "the same track"?
