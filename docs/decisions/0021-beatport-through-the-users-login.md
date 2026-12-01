# ADR-0021: Beatport through the user's own login, beside the file

Status: **Accepted**

## Decision

Muse signs in to Beatport's API the way its docs page does, with the user's own login and the docs page's client ID. It keeps the tokens in the Keychain and never the password. Tracks from Beatport and Downtify are looked up in the background, on the Writer only.

What Beatport says is kept in the Work's file under `.muse/`, beside what the user edited. Enrichment never touches the audio file: approving writes the values and the cover that count into it, through the Journal.

## Context

Beatport's API has no sign-up for other apps (#54). Its docs page's client has no secret and accepts only its own redirect address, so Muse reads the code from the redirect instead of following it. A password grant, and any other client ID, isn't possible.

Writing to each file as it is looked up would fill the Journal with changes nobody made, and ⌘Z after an approval would undo a lookup instead. Kept beside the file, every Origin's value stays there to switch to, and a wrong match costs nothing.

## Consequences

- Beatport can end this at any time. A sign-in it no longer takes shows as expired, and tracks wait for a new one rather than go without. Without any account, nothing waits. Partner access is needed before a public release.
- A track is matched by the track ID in a Beatport file's name, then by ISRC, then by artist, title and a length within 2 seconds. The same artist and title need the same mix; "Original Mix" counts as no mix. Anything less certain is a Pick a match card, and nothing close is a No match card. Those cards hold back a track that has every Required field, too.
- Several releases of one ISRC are one recording: the one on the album the file names is used, else the earliest.
- The same question is asked once. An edit that changes the ISRC, artist or title of an unmatched track asks again.
- Picking a match, or keeping a track's own tags, is the user's and goes into the Journal. What Enrichment finds isn't an action and doesn't.
- A Beatport cover is kept in the cache and counts at once, unless the user set a cover. Another machine shows the file's own until it is approved.
- An edit overwrites the tag in the file, as before (ADR-0007), so the file's earlier value isn't offered after one. Undo has it.
