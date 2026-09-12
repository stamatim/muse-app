# Muse discovery

This folder is the working memory for figuring out what Muse should become.

The product is not specified yet. That is intentional. We are treating discovery as a long conversation: analyze what already exists, notice the gaps, then decide features only after the jobs and tastes become obvious.

## How we work

1. **Observe first.** Map existing tools, workflows, and pain before inventing features.
2. **Keep a working thesis, not a spec.** The thesis can be wrong. We rewrite it when evidence changes.
3. **Ask before assuming.** Personal taste, music habits, and big-picture goals matter more than a generic "DJ + audiophile" feature list. Ask one question at a time.
4. **Decide in layers.** Intent → jobs → capabilities → first slice → roadmap. Skip a layer and the product becomes a pile of features.
5. **Prototype to learn, not to ship.** Diagrams, thought exercises, and thin verticals exist to make tradeoffs visible.

## Documents

| File | Role |
| --- | --- |
| [landscape.md](./landscape.md) | What already exists, who it serves, and where it breaks |
| [jobs-and-pains.md](./jobs-and-pains.md) | Jobs to be done and the structural problems underneath them |
| [working-thesis.md](./working-thesis.md) | Current guess at what Muse is and is not |
| [interview.md](./interview.md) | Answers, in order, as they arrive |
| [questions.md](./questions.md) | Remaining questions; ask one at a time |

## Decision log

Keep short, dated notes here when a preference or constraint becomes real.

- 2026-09-12 — Started discovery. Repo is greenfield. Working name: Muse. Framing from Stamati: local-first music management for DJs, audiophiles, and power users. Requirements are intentionally incomplete.
- 2026-09-12 — Stamati: local DJ + audiophile, frequent shows. Felt jobs: source quality files → organize files → accurate metadata/album → consistent filenames → live setlists. Ask questions one at a time.
- 2026-09-12 — Path: SoundCloud/Beatport → metadata+art → filename → processed → move → track record → Rekordbox analyze/grid/cues → playlists. Same work allowed across wav/mp3/m4a.
- 2026-09-12 — Ledger today: `scdl --archive` (SoundCloud ids only). Beatport cannot join it. Desired identity: same waveform = same track, across store, name, and format.
- 2026-09-12 — Matched files are compared; keeper wins on quality + metadata + art. USB may still want mp3/m4a because wav is large and slower on older players.
- 2026-09-12 — Library holds one keeper. The loser is demoted to cold storage, not permanently deleted.
- 2026-09-12 — USB lighter files are created from the keeper, not sourced as a second download. Persist-on-disk vs stick-only is still open.
- 2026-09-12 — Created lighter files stay on disk. scdl ≈ m4a; Hypedit/manual ≈ mp3 or wav. Do not promote m4a to wav. Quality is scenario-relative (bedroom / small venue / club / festival).
- 2026-09-12 — Quality target: appropriate clarity for speaker-system size. Bitrate is an example signal; he is not sure it is the right measure. No numeric bars.
- 2026-09-12 — No personal PA-scale failure; speaker fitness is precautionary. Some SoundCloud files sound bad; format may be unrelated.
- 2026-09-12 — If a file sounds unplayable, it is not used. Ear gate; destination of the file still unknown.
- 2026-09-12 — Unplayable files are probably deleted. Cold storage remains for match losers, not for junk audio.
- 2026-09-12 — Workshop is Crates (inbox → manual metadata → Collection or DJ Library → Rekordbox). Picard abandoned: clunky, MusicBrainz coverage too thin.
- 2026-09-12 — Muse replaces Crates. Crates hurts: slow, awful UI, not intuitive, buggy. Overlap is fine; Muse must also add features Crates lacks.
- 2026-09-12 — UI bar: performant, reliable, beautiful, delightful, simple; hand-crafted. Keep: crates, playlists, Rekordbox playlist export. Add: explicit processed, large-library management, yt-dlp, optional AI, cliamp-like visualizer. Crates has no processed flag.
- 2026-09-12 — "Large library" = at 10k+ tracks, hard to track, organize, and find music for sets. Wants help creating/curating timed sets (45 / 60 / 120 min).
- 2026-09-12 — Set method: vibe + crowd → genre/energy arc → hunt old sets/crates/recent/WIPs/unreleased → order + mix plans, in key. Break point not yet named.
- 2026-09-12 — Sequence is the hard part: whether a seat sounds good, and how each song mixes into the next.
- 2026-09-12 — Handoff constraints (all matter): key, energy, genre, BPM, vocals, phrasing.
- 2026-09-12 — Trusts key, genre, BPM, vocals as data. Energy and phrasing are ear calls.
- 2026-09-12 — Correction: vocals clash (A vs B) is also an ear call. Energy/phrasing/clash are not written down.
- 2026-09-12 — Muse should remember energy, phrasing, and vocal-clash judgments after he decides them.
- 2026-09-12 — Mix memory is a directed graph: A→B plus technique (gradual, fader swap, echo out, …). Seed track → next options (known edge, genre, key). Filename still open.
- 2026-09-12 — A→B edges are usually figured out while prepping, not after the gig.
