# ADR-0011: One keeper; losers to cold storage; unplayable to the Trash

Status: **Accepted** (amended 2026-11-29: what v1 does on its own)

## Decision

Each work has one keeper in the library, chosen by quality, metadata, and art. Same-format duplicates are rejected. A non-keeper in another format is moved to `cold storage`. A file the user judges unplayable is moved to the OS Trash (not permanently deleted) and never cold-stored. Muse asks for confirmation before every move to the Trash.

## Context

The user wants one honest copy per work without losing a file they might want later. Unplayable files have no future use in the library. The product owner chose the OS Trash over a permanent delete, with a confirmation step first.

## Consequences

- Cold storage is a real, browsable room.
- Trashing an unplayable file is the only path that removes audio from the library, and Muse never permanently deletes audio (NFR-302).
- No file reaches the Trash without an explicit confirmation (FR-309).
- A mistaken call can be undone from the Trash; emptying it is the user's choice, outside Muse.
- Lighter USB encodes are derivatives Muse creates from the keeper, not second downloads (FR-803–FR-805).
- Better means the format: AIFF, then other lossless, then everything else. An arrival in a better format replaces the Keeper once it is Ready; any other arrival of that Work goes to Cold storage. Metadata and art only decide between two Inbox files of one format.
- Files are one Work when their samples are equal, or when their fingerprints agree closely from start to end (`same_recording` in `crates/identity`). The limits are strict: a missed match leaves two files alone, a wrong one moves a file. For a WIP only equal samples count, because a new mixdown can be closer than two encodes are.
- Only arrivals set off a move. Two Library files of one Work, put there by hand, stay until something replaces them.
- Cold storage has a folder for each reason (`Duplicates`, `Replaced`, `Old versions`, and `Conflicts` for the side of a Sync conflict that wasn't kept, ADR-0020), so the reason shows in Finder and survives a lost Journal (ADR-0005).
- A newer Version of a WIP is a different Work, never a Duplicate. Muse only suggests the link, from artist and title; once the user confirms it, the newer one replaces the old, which goes to `Old versions` (#70).
- A WIP's WAV goes into the Library as an AIFF of the same samples, made on approval; the WAV goes to `Replaced`, as the AIFF replaced it. Undo takes the AIFF away again: its audio is the WAV's, so nothing is lost. A WAV that can't be carried over bit for bit is refused, not converted with loss.
- What the user puts in the Inbox (undo, un-process, restore) is listed under `leaveAlone` in the Work's file, and Muse never moves it on its own. Approving it makes it the Keeper.
- Nothing is approved until the whole Library has been read once on that machine.
- A Keeper that rekordbox has on any Mac, or may have, is never replaced without asking, whether Muse or an approval would do it. The question is the Upgrade available card, or the same card without that name when the arrival is no better (`ResolveCard`). A swap is refused when the Keeper or its status changed since the card was drawn. ⌘Z doesn't take a file out of the Library that rekordbox has, or that a Mac can't tell about; undoing it by name in History does. A Mac that merely hasn't checked in doesn't stop ⌘Z. Keeping what there is moves the arrival to `Cold storage/Duplicates`.
- rekordbox is looked at again right before a swap that needs no one's say-so.
