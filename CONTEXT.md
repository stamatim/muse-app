# Muse

The workshop before the booth: Muse takes audio files that arrive from any source, makes them honest (tags, art, filename, one copy per work), and places them in the folder rekordbox imports from.

## Language

### Arrival

**Source**:
Where a track came from: Downtify, Beatport, WIP, or Other. Set at intake by the inbox subfolder the file landed in, and remembered permanently after the file leaves the inbox.
_Avoid_: origin, provider, store

**WIP**:
The Source for an unreleased track sent directly by a friend or another producer. It has no ISRC or label, and newer Versions of it may arrive later.
_Avoid_: demo, promo, unreleased

**Inbox**:
The room where arriving files wait to be processed, split into one subfolder per Source.
_Avoid_: downloads, queue, staging

### Identity

**Work**:
One piece of music, independent of file, format, or filename.
_Avoid_: song, track (when meaning the music rather than the file)

**Version**:
A distinct rendering of a Work, such as a WIP's newer mixdown. Different Versions have different audio.
_Avoid_: revision, edit, mix

**Keeper**:
The single file Muse keeps in the Library for a Work. A better-format file of the same audio replaces it; the replaced file goes to Cold storage.
_Avoid_: master, primary, original

**Duplicate**:
A second file with the same audio as an existing file. In the same format it is rejected; in another format it competes to become the Keeper.
_Avoid_: copy, dupe

**Version link**:
The Attention card asking whether a new WIP is a newer Version of a WIP in the Library with the same artist and title. Linked, it becomes the Keeper and the old Version goes to Cold storage; kept apart, the two are separate Works.

**Upgrade available**:
The state of a Keeper that is in rekordbox, or may be, when a better-format file of the same audio arrives. Muse never swaps such a Keeper silently.

### Processing

**Required fields**:
The tags a track must have before it can be Processed. Title, Artist, and Cover always; ISRC and Label too when the Source is Beatport or Downtify; never for a WIP.

**Enrichment**:
Filling in a track's tags from its Source's catalog (Beatport for label, catalog number and related fields, for Beatport and Downtify tracks; Spotify for Downtify tracks too), then confirmed by the user rather than typed. Only the tracks of those two Sources are enriched.
_Avoid_: auto-tag, lookup, scraping

**Processed**:
The state of a track that passed its Required fields, filename, and duplicate checks and was moved from the Inbox into the Library. Processing and moving are one act; un-processing moves the file back to the Inbox.
_Avoid_: done, approved, finished

**Ready lane**:
The part of the Inbox holding tracks that matched exactly and have every Required field, waiting only for the user's approval.
_Avoid_: queue, approved list

**Attention card**:
An Inbox item Muse cannot resolve safely on its own, such as no match, a fuzzy match, a missing Required field, an Upgrade available, a Version link, a Sync conflict, or an unplayable file.
_Avoid_: error, issue, task

**Journal**:
The record in `.muse/` of every move, rename, and tag write, kept before each one runs. It is what lets an interrupted change finish or roll back, and what undo reverses.
_Avoid_: log, history file

**Origin**:
Where a tag's current value came from: Beatport, Spotify, File, or You. The value from You always wins, then Beatport, then Spotify, then File.
_Avoid_: provenance, source (Source means where the track came from)

### Machines

**Writer**:
The one machine currently allowed to change the vault. Every other machine running Muse is read-only until it takes over.
_Avoid_: primary, host, master

**Sync conflict**:
A Syncthing conflict copy of a vault file. It is never treated as an arrival; the user picks which version to keep. The file Syncthing kept under its own name is the **original**, the other the **conflict copy**; whichever is kept takes the original's name, and the other goes to Cold storage.

### Rooms

**Library**:
The single folder of processed Keepers that rekordbox imports from.
_Avoid_: collection, DJ library, crate

**Cold storage**:
The room for replaced or superseded files Muse will not delete.
_Avoid_: archive, trash
