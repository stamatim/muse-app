# ADR-0020: Syncthing-synced vault with a single Writer

Status: **Accepted**

## Decision

The whole vault syncs across the user's machines (MacBook Pro, Mac Mini, Linux laptop) with Syncthing; `cache.sqlite` is excluded via `.stignore` and rebuilt per machine. Only one machine at a time is the Writer, recorded by a lock file with a heartbeat in `.muse/`; other machines open read-only and can take over a stale lock. Every path Muse stores or compares, including rekordbox's, is relative to the vault root, because the vault sits at the same place under each home directory but usernames differ.

## Context

Two machines processing the same Inbox file would create duplicates or Syncthing conflict files. A server or shared database would contradict ADR-0005 (folders are the truth). rekordbox runs on both Macs with separate databases, so "in rekordbox" is a per-machine fact.

## Consequences

- Each Mac writes its own rekordbox status file into `.muse/`; the Writer treats a track as in rekordbox if any machine reports it.
- The file is `.muse/rekordbox/<name>-<id>.yaml`: the machine's name, its vault paths, `read` or `unreadable`, and when it last read the database. It checks in every ten minutes, or at once when something changed. An `unreadable` one keeps the paths that were last read. Readers write theirs too; that, the cache and `.stignore` are all they write. A Mac without rekordbox writes none.
- A Mac that hasn't checked in since a Keeper came to the Library (since this machine's cache first saw its path there) makes that Keeper's status unknown. An older Keeper that such a Mac imported since, and a Mac that never ran Muse, are gaps we accept.
- A Mac that is gone for good, or was renamed, leaves its old file. The Writer can forget it on the Library page.
- Syncthing `*.sync-conflict-*` files are never ingested; they surface as Sync conflict cards (#69). Only a conflict copy of an audio file in the Inbox or the Library gets one, and only once its original, in the same folder, has been read. The card shows the tags that differ and whether the audio does. Keeping one version puts it at the original's path and moves the other to `Cold storage/Conflicts`, under the original's name, as one journaled, undoable action. The answer is refused when either file changed since the card was drawn.
- Muse never moves a file that has a conflict copy beside it on its own: approving it, replacing it as a Keeper, moving it aside as a Duplicate and un-processing it all wait until one version is kept, so a copy is never left with nothing to be a copy of. One whose original went some other way (Finder, another app) has no card, and stays where it is.
- v1 ships for macOS only (ADR-0013 stands); the Linux laptop holds a replica.
- The lock is `.muse/writer.yaml`. The Writer checks in every minute, a lock five minutes old may be taken over, and quitting lets go of it. A Writer that couldn't check in for four minutes (sleep, a full disk) stops, and carries on only after a minute in which no takeover arrived.
- Syncing takes time, so two machines that can't reach each other can both be the Writer until they can. The lock's `term` goes up with each change of Writer; the higher term wins, then the earlier claim.
- `.stignore` never syncs, so every machine writes its own. It only works when the vault is the Syncthing folder itself.
