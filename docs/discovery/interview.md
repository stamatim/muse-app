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

## 2026-09-12 — The duplicate record, and what "same track" means

**Asked:** How do you keep the record that stops duplicates — what is it, and what makes two files "the same track"?

**Answer:**

- SoundCloud downloads go through `scdl` (`pipx install scdl`), which uses yt-dlp.
- `scdl --archive` writes each downloaded SoundCloud track id to a txt file. That file *is* the current ledger.
- Beatport purchases have no way into that archive today.
- Ideal identity: two files are the same track if their **waveforms** match, regardless of file format.
- Example: the same tune from Beatport and from SoundCloud is the same track, even if names and formats differ.

**What this changes:**

- The live ledger is a **store-specific download archive**, not an acoustic index. It only knows SoundCloud ids.
- Beatport is a first-class hole in the same-track story, not a minor extra source.
- Desired identity is **waveform equality**, not filename, tags, or store id.
- Muse, if it owns intake, should generalize `--archive` into a source-agnostic ledger keyed by audio, with store ids as aliases.

## 2026-09-12 — When two waveforms match

**Asked:** When two files share a waveform, what should happen to the files?

**Answer:** Compare them and keep the one worth keeping, judged on **quality, metadata, and album art**. WAV usually costs more USB space, so there are times to put `m4a` or `mp3` on the stick instead. WAV can also load more slowly on older DJ players.

**What this changes:**

- Same track is still one work. Choosing a keeper is a **review**, not an automatic "highest bitrate wins."
- Keeper criteria are plural: audio quality *and* tag/art completeness.
- **Library file** and **USB file** are different jobs. A lossless original can lose the gig because of stick space or old-player load time.
- Unresolved at the time: after the comparison, does the loser leave the disk?

## 2026-09-12 — The loser leaves the library, not the world

**Asked:** After you pick a keeper, does the other file leave the library — and is the lighter USB file kept on disk or created at export?

**Answer (library half):** Yes. The other file leaves the library in favor of the kept file. It should not be permanently deleted. It goes to **cold storage**, still reachable later if needed.

USB half: not answered yet.

**What this changes:**

- A track now has three file states: **inbox / unprocessed**, **library (one keeper)**, **cold storage (losers, recoverable)**.
- Cold storage is a first-class place, not Trash and not the collection Rekordbox should see.
- Delete is the wrong verb. Demote is the right one.

## 2026-09-12 — The USB encode is created, not sourced

**Asked:** Is the lighter USB file something you keep on disk, or something you would create when you build the stick?

**Answer:** If the only copy is a wav, he would not try to source another format of the same track. The lighter file would **need to be created**.

**What this changes:**

- A second format is a **derivative**, not a second acquisition. Do not send the user back to SoundCloud/Beatport just to get an `mp3`.
- Transcode-from-keeper is in scope for USB prep.
- Still open at the time: after creation, does that `mp3`/`m4a` stay on disk?

## 2026-09-12 — Derivatives stay on disk; quality is scenario-relative

**Asked:** When that lighter file is created, should it stay on disk for the next stick, or exist only on the USB?

**Answer:** Stay on disk.

Also offered, unprompted:

- `scdl` / yt-dlp SoundCloud downloads are almost always `.m4a`.
- A manual Hypedit (or similar) download of a SoundCloud track may be `mp3` or `wav`.
- You should not "turn an m4a into a wav" to gain quality. That direction is fake.
- There needs to be a way to tell whether a file meets the quality bar for a **scenario**: bedroom, small venue, club, festival stage, etc.

**What this changes:**

- A track may have a **keeper plus persisted derivatives** on disk. Derivatives are children, not second acquisitions. Acquired waveform-matches still lose to cold storage.
- Transcode is **downward only**: wav → mp3/m4a is allowed. m4a → wav is not a quality upgrade.
- Source predicts container: CLI SoundCloud ≈ m4a; Hypedit/manual ≈ mp3 or wav; Beatport still its own path.
- "High quality" is not one number. Fitness depends on the room. An m4a can be honest and still fail a festival.
- Hypedit is a real intake path, not a footnote.

## 2026-09-12 — Quality means fitness for the speakers

**Asked:** For bedroom, small venue, club, and festival, what makes you say a file is not good enough?

**Answer:** He wants the most appropriate quality for the **size of the speaker system**. Clarity on that system should be accounted for. Bitrate is an example of a signal; he is not sure it is the right one.

**What this changes:**

- The target is **perceived clarity on the PA you will actually play**, not a universal lossless religion.
- Room size / speaker scale is the axis he named. Bedroom → festival is a proxy for that axis.
- Bitrate may appear in a future heuristic. It is **not** the spec. Do not invent kbps tables yet.
- The standard is still felt, not measured.

## 2026-09-12 — No PA-scale failure yet; SoundCloud can sound bad anyway

**Asked:** When has a file sounded wrong on a bigger system than you prepared for — what did you notice, and what kind of file was it?

**Answer:** He has not encountered that himself. He wants precautions so it never happens. Some SoundCloud downloads already don't sound good, and that **may have nothing to do with file format**.

**What this changes:**

- Speaker-scale fitness is a **precaution**, not a scar. Do not overfit the product to a festival disaster that has not happened.
- The live quality pain is **SoundCloud files that sound bad**, cause unknown, container not assumed.
- Format, bitrate, and "m4a vs wav" are insufficient explanations. The encode, the upload master, clipping, loudness, or the mix itself may be the problem.
- A useful check would hear or inspect the audio, not only read the header.

## 2026-09-12 — Unplayable means do not use

**Asked:** When a SoundCloud file doesn't sound good, what do you notice — and what do you do with that file?

**Answer:** If it sounds **unplayable**, he will not use it.

**What this changes:**

- Playability is a binary gate on the way into the working library: playable enough, or not used.
- "Unplayable" is an ear call, not a format call. What it sounds like is still unnamed.
- The file's destination after rejection is unknown (delete, cold storage, sit in inbox).

## 2026-09-12 — Unplayable files are deleted

**Asked:** When you decide a file is unplayable, what happens to it — delete, cold storage, or leave it in the inbox?

**Answer:** He would **probably delete it**.

**What this changes:**

- Two different exits: waveform-match **losers go to cold storage**; **unplayable files are deleted**.
- Delete is a probable habit, not a sworn law. Muse should make delete feel reversible enough that "probably" does not become a scare, but should not treat trash as the same room as cold storage.
- The working library should never see an unplayable file.

## 2026-09-12 — Picard abandoned; Crates is the workshop

**Asked:** Before Rekordbox, what do you use to fix metadata, add album art, and rename the file?

**Answer:**

- Tried **MusicBrainz Picard**. Idea admirable, product clunky. Many songs were **not in the database**, so he left it.
- Now uses **[Crates](https://crates.app)**. It finds unprocessed files in the inbox. He updates metadata **manually, song by song**. Once processed, he adds the file to Crates **Collection** or **DJ Library**, then imports into Rekordbox.

**What this changes:**

- The pre-Rekordbox app is not hypothetical. **Crates already has Inbox / processed / Collection / DJ Library / Rekordbox handoff.**
- Manual tagging is the current cost of honesty. Auto-lookup failed because **his catalog is not MusicBrainz-shaped** (SoundCloud, DJ tools, missing releases).
- Collection vs DJ Library is a real split he already uses (listening keepers vs gig-ready).
- Muse must explain itself *against Crates*, not only against Rekordbox and Picard.
- Filename tool is still unnamed; it may be Crates rename, or still by hand.

## 2026-09-12 — Muse replaces Crates

**Asked:** What still hurts about Crates — why isn't it already enough?

**Answer:** Slow. Awful UI. Not intuitive enough. Lots of bugs. He wants to **eventually replace Crates with Muse**. Muse will overlap with Crates, and must also include **features Crates lacks**.

**What this changes:**

- Relationship is decided: **replace**, not sit beside. Overlap is expected and fine.
- Taste bar vs Crates: **fast, good-looking, intuitive, reliable.**
- Scope bar vs Crates: keep the jobs that work (inbox → process → Collection / DJ Library → Rekordbox), add the jobs Crates does not do (waveform ledger, Beatport archive, quality fitness, USB derivatives, setlists — candidates, not a locked list).
- The missing-feature list is still his to name.

## 2026-09-12 — Taste bar, keep from Crates, add what it lacks

**Asked:** Which features does Crates lack that you already know you want in Muse?

**Answer:**

UI: performant, reliable, beautiful, delightful, simple. Should look like a **senior design engineer crafted it by hand**.

Crates has **no first-class "processed"** mark. (Inbox vs Collection is his workaround.)

Keep from Crates: building crates of tracks, creating playlists, exporting playlists to Rekordbox.

Lacks, in his words:

- A good way to **manage a large library**
- A way to **download music with yt-dlp**
- **Optional AI assistance** for tasks
- A beautiful **music visualizer**, in the spirit of [cliamp](https://www.cliamp.stream/) (spectrum / waveform / particle, Winamp-for-the-shell energy)

**What this changes:**

- Craft UI is a **requirement**, not a later skin. Slow or generic UI is a failed Muse even if features land.
- **Processed** must be an explicit state, not "I moved it out of Inbox."
- Crates overlap is now specific: crates, playlists, Rekordbox playlist export stay.
- yt-dlp moves from a side CLI (`scdl`) to an in-app acquisition job.
- AI is welcome if optional — not a Picard-style forced lookup.
- A visualizer is a named delight feature, with cliamp as the taste reference. It is not the librarian.
- "Large library" is named and still undefined (scale, search, folders, performance).

## 2026-09-12 — Large library means set-finding at 10k+

**Asked:** When Crates fails at a large library, what actually breaks — search, browsing, speed, folders, or something else?

**Answer:** At **10,000+** tracks it becomes hard to keep track of the library, organize it, and **find music to put in sets**. He wants help **creating and curating a set** of a given length — 45, 60, 120 minutes, etc.

**What this changes:**

- "Large library" is not primarily a slow table. It is **lost in the collection when you need a set**.
- Original struggle #5 (live setlists) and this gap are the same job.
- Duration is a first-class constraint: a set is a timed object, not an endless crate.
- Help should **create and curate**, not only store playlists. How much automation vs steering is still open.
- Neighbors exist (SetFlow and similar). Muse still has to feel like the hand-crafted home, not a set-generator sidecar.

## 2026-09-12 — How a set is built

**Asked:** When you build a 60-minute set today, how do you do it — and where does it fall apart?

**Answer (how):**

1. Start from **vibe** and **crowd**.
2. Decide genre shape: all house? which house (tech, bass, minimal, afro, minimal tech, …)? mix in dubstep or trap?
3. Decide **progression** — how it should feel, where energy needs to rise.
4. Hunt **existing library**: previous sets, crates; keep a pile of candidates.
5. Hunt **recent** tracks.
6. May include **his own clips in progress** and **unreleased music from other artists**.
7. Then **order** start to finish and plan **how each mix happens**.
8. **Mix in key** — the set has to sound right, not only look right on paper.

Where it falls apart: not answered yet.

**What this changes:**

- A set starts as **intent** (vibe, crowd, genre palette, energy arc, duration), then becomes a **candidate pile**, then a **sequence with mix plans**.
- Previous sets are a source, not just history.
- The library is not only processed commercial files. **WIPs and unreleased** tracks are legal set members.
- Harmonic mixing is a real constraint, not a nice-to-have.
- Muse should not jump to "generate a playlist." The thinking at the top is the product too.

## 2026-09-12 — Sequence is the hard part

**Asked:** Where does this process fall apart or get painful?

**Answer:** **Sequence** is probably the hardest part. He gets stuck on whether something **sounds good**, and on **how each song mixes into the next** — and *how* that mix happens.

**What this changes:**

- The wound is not "I cannot find any tracks." It is **committing to an order and a transition**.
- Two stuck points: (1) does this track belong / sound right in this seat, (2) can I mix A → B, and by what method.
- A set helper that only suggests a bag of compatible keys is incomplete. It has to help **audition and decide the handoff**.
- Rekordbox still owns live mixing. Muse's job here is prep: hear the join, not perform it on Saturday.

## 2026-09-12 — What a handoff has to respect

**Asked:** When a mix from A to B gets you stuck, what usually fails — key, energy, BPM, vocals, phrase, or something you only hear when you try it?

**Answer:** **Key, energy, genre, BPM, vocals, and phrasing** are all important. He added genre to the list. No single winner.

**What this changes:**

- A transition is a **six-way fit**, not a Camelot-only problem.
- Genre sits with energy and key as a sequencing constraint, not only as a tag for filing.
- Vocals and phrasing are first-class. Those are often ear-only unless Muse (or Rekordbox) stores phrase/vocal info.
- Do not rank these until he does. Software that optimizes one and ignores the others will feel wrong.

## 2026-09-12 — Trusted data vs ear

**Asked:** Which of those six do you already trust as data, and which do you only know by listening?

**Answer:** He usually **trusts key, genre, BPM, and vocals** as data. **Phrasing and energy** he has to determine himself.

**What this changes:**

- Muse can treat key / genre / BPM / vocals as **fields to show, filter, and check** on a handoff (once we know where they live).
- Energy and phrasing are **human judgments**. Auto-filling them as if they were BPM would be a lie. Optional AI might *suggest*; he still decides.
- Vocals as a *track fact* seemed trusted; see the correction below.
- Where key / genre / BPM actually come from (Rekordbox, Crates, his tags) is still open.

## 2026-09-12 — Vocals clash is ear; judgments are not written down

**Asked:** When you determine energy and phrasing yourself, do you write that down anywhere, or does it stay in your head?

**Answer:** **Vocals are also an ear call** — Track A can fail with Track B because the vocals clash. He does **not write energy or phrasing down** anywhere.

**What this changes:**

- Split vocals into two things: a possible track field ("has vocals") vs **pairwise clash**, which is ear-only like energy and phrasing.
- Trusted **track data** for sequencing: **key, genre, BPM**.
- Ear / pairwise: **energy, phrasing, vocal clash**.
- Those judgments **live only in his head**. They evaporate between sessions. Muse could remember them *after* he decides — he does not do that today.
- Do not auto-write energy, phrasing, or "mixes with" as if they were BPM.

## 2026-09-12 — Remember the ear judgments

**Asked:** If you decide energy, phrasing, or that A clashes with B, should Muse remember that for next time?

**Answer:** **Yes.**

**What this changes:**

- Muse-owned work now includes **energy, phrasing, and pairwise vocal-clash** (and likely "mixes / does not mix") as first-class memory — written only after he decides.
- That memory is why a local index exists beyond tags on disk. Rekordbox will not hold A-vs-B clash.
- How he wants to express energy/phrasing (number, words, marks) is still open. Do not invent a scale yet.

Filename question parked — he continued the set thread.

## 2026-09-12 — A directed mix graph

**Asked:** (filename) He answered a deeper version of remember-the-judgments instead.

**Answer:** Muse should track **which tracks go well together** and **how he likes to mix them** (gradual mix, sudden fader swap, echo out, etc.). Edges are **directed**: A→B can work when B→A does not; C↔D can be mutual. Example: A→B, C→D, D→C, A→D.

Picking the **first song** should immediately offer next-track options: similar genre, in key, or a **transition he already knows works**.

```mermaid
flowchart LR
  A --> B
  A --> D
  C --> D
  D --> C
```

**What this changes:**

- The memory is a **directed graph of transitions**, not a flat "sounds good" flag. Edge data includes **mix technique**.
- Set building becomes: choose a seed → walk known-good edges, with key/genre/BPM as other lenses — not generate a whole set from scratch.
- Clash can be a negative edge later; the named want is **positive known-good** plus *how*.
- Filename format is still unknown.

## 2026-09-12 — Edges are learned in prep

**Asked:** When would you add "A goes into B" — while prepping, after you played it out, or both?

**Answer:** Usually he figures this out **while prepping**.

**What this changes:**

- The mix graph is a **studio/prep artifact**, not a gig diary (unless that comes later).
- Muse must be useful in the same session where he tries A→B — mark the edge while the mix is still in his ears.
- After-gig capture is not the default path. Do not design the first slice around show history.

## Next question

When you are prepping, how do you try A→B today — Rekordbox decks, headphones only, or in your head?
