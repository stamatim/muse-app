# Open questions

Ask **one question at a time.** Capture the answer in [interview.md](./interview.md) before asking the next.

Answer in whatever form is natural: a rant, a list, "I don't know yet," or "this question is the wrong question." Wrong questions are useful too.

Priority is about *how much the answer changes the product*, not about how easy the question is.

## You, and how music actually lives in your life

These matter more than any competitor matrix.

1. **What is your real relationship to music right now?** Playing out, bedroom mixing, collecting, hi-fi listening, producing, all of it at different intensities? Which one hurts when the software is bad?
   - *Answered 2026-09-12.* Local DJ + audiophile, frequent shows. Hurts: source quality files, organize files, accurate metadata/album, consistent filenames, live setlists.
2. **Walk through a real week.** Where does new music arrive? Where do you listen? Where do you prepare? Where do you get angry?
   - *Answered 2026-09-12 as a path, not a week.* SoundCloud/Beatport → metadata+art → filename → processed → move → duplicate record → Rekordbox analyze/grid/cues → playlists. Ledger is `scdl --archive` (SoundCloud ids). Ideal same-track test is waveform, not name or format.
3. **What does your library look like?** Rough size, formats (MP3 / AIFF / FLAC / WAV / DSD), folder religion, one disk or many, laptops plus a desktop, NAS or not.
4. **Which apps do you already live in?** Which do you love despite their flaws? Which do you open only because you have to?
   - *Answered 2026-09-12.* Workshop is [Crates](https://crates.app): Inbox → manual tags → Collection or DJ Library → Rekordbox. Picard abandoned (clunky; MusicBrainz misses his songs).
5. **What have you already tried to build or script?** A personal toolchain is often the first draft of the product.
   - *Partial 2026-09-12.* `scdl --archive` is the current script-shaped ledger. Identity wish: waveform match across stores.

## Taste

6. **What does intuitive mean to you?** Invisible automation, or visible power with humane defaults? Do you want to feel the machinery?
   - *Partial 2026-09-12.* Performant, reliable, beautiful, delightful, simple. "Look like a senior design engineer crafted it by hand." Still not a definition of the interaction model.
7. **Which room should the UI feel like?** Dark studio, warm listening room, archival reading room, something else. Can it be more than one mode?
8. **Keyboard, mouse, or both?** Do you think in tables and queries, or in covers and crates?
9. **How do you feel about AI touching tags?** Fine if local / reviewable, exciting if it saves Sundays, or a last resort after fingerprints and MusicBrainz?
   - *Partial 2026-09-12.* Wants **optional AI assistance for tasks**. Not a forced Picard. Which tasks is still open.
10. **How precious are the files?** May Muse rewrite tags and rename by default, or must every write be a reviewed commit?

## Big-picture goals

11. **Who is this for first?** You for the next year, a small public of people like you, or a real product from the beginning?
   - *Partial 2026-09-12.* Immediate job: replace Crates in his own workflow. Broader audience still open.
12. **What would make Muse a failure even if it shipped a lot of features?** Examples: feels like Electron junk; writes tags you did not approve; never leaves your machine so you abandon it; becomes Rekordbox with extra steps.
   - *Partial 2026-09-12.* Slow, ugly, unintuitive, or buggy like Crates would fail even with more features. The positive craft bar is set.
13. **What is local-first, in your mouth?** No account ever; optional encrypted sync later; self-hosted on a NAS; "the files stay, the index can travel."
14. **How should Muse relate to Rekordbox / Serato / Roon / beets / Crates?** Replace, sit above, sit beside, import-only, export-only?
    - *Answered 2026-09-12.* Replace Crates eventually. Rekordbox stays the booth. Overlap with Crates is expected; Muse must also add what Crates lacks.
15. **Platforms you will actually use daily?** macOS, Windows, Linux, iOS, Android. Which one is home?
16. **Open source, personal, or commercial?** This changes what "done" looks like and how sharp the first slice can be.
17. **Which anti-jobs are real?** See the list in [jobs-and-pains.md](./jobs-and-pains.md). Especially: is live performance in-scope ever?

## Product-shaping forks

18. **If you could only ship one of these in the first year, which wound gets closed?** Dirty intake, lost cues / lock-in, lifeless browsing, duplicate chaos, or weak playback.
19. **Do you care about streaming as a source, a reference, both, or a contaminant?**
20. **How wide is "music"?** Club 12"s only? Also albums, classical, jazz, mixtapes, radio rips, live recordings, video? The ontology changes if Grateful Dead tapers and CDJ users share an app.
21. **Is analysis (BPM, key, energy, phrase, cues) something Muse should compute, import, or both?**
   - *Partial 2026-09-12.* Trusted track data: key, genre, BPM. Ear / pairwise: energy, phrasing, vocal clash. Judgments are not written down today.
22. **Multi-library or one universe?** DJ tools vs listening library vs archival vault — same app, same database, or hard walls?

## How you want this discovery to feel

23. **What should the next few turns look like?** More landscape (deeper dives on 2–3 products), a taste interview, sketches of UI modes, a domain model, or a tiny prototype you can click?
24. **Are there reference objects outside music software?** A notes app, a photo library, a DAW, a file manager, a game you think has the right density of power.
   - *Partial 2026-09-12.* [cliamp](https://www.cliamp.stream/) is the visualizer taste reference. UI craft: "senior design engineer, by hand."

---

Currently asking: how he tries A→B while prepping (Rekordbox, headphones, in his head).

Filename format is parked (asked 2026-09-12; he continued the mix-graph thread).
