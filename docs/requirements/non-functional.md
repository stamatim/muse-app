# Non-functional requirements

Same ID, phase, and status rules as [functional.md](./functional.md). All below are phase `now` unless marked.

---

## Performance at scale (NFR-1xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-101 | Every library view stays responsive with a vault of 10,000+ tracks: scrolling, sorting, searching, and selecting do not stall the UI. | Accepted — see OQ-N101 |
| NFR-102 | Decode, identity, tag I/O, audio, and visualizer analysis run on the native side, off the UI thread. The UI stays interactive while a batch is being identified. | Accepted |
| NFR-103 | Opening an already-indexed vault uses the SQLite cache and does not re-decode every file. | Accepted |
| NFR-104 | Large lists render as GPU elements in the native tree, not as a DOM. | Accepted |

## Memory (NFR-2xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-201 | Muse runs no Chromium, Electron, or webview process. | Accepted |
| NFR-202 | Audio buffers, decoded samples, and visualizer data live on the native side, not in the JS heap. Downsampled file peaks (256 buckets) may cross the bridge; PCM does not. | Accepted |
| NFR-203 | Muse stays lean on memory: no browser engine, and no large data (audio, decoded samples, full-library lists) held in the JS heap. No numeric target yet. | Accepted |
| NFR-204 | A numeric memory budget at 10,000+ tracks (idle and while playing). Open item: set it after measuring Muse on real libraries. | Proposed |

## Reliability and data safety (NFR-3xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-301 | A move, rename, or tag write that is interrupted (crash, quit, full disk) leaves the file intact at either its old or its new state, never truncated or lost. | Accepted |
| NFR-302 | The only operation that removes audio from the library is the user marking a file unplayable (FR-308), which moves it to the OS Trash. Muse never permanently deletes audio. Match losers, toggles, and processing only move files. | Accepted |
| NFR-303 | Deleting the SQLite cache loses no user data. Reopening the vault rebuilds an equivalent index from disk and `.muse/`. | Accepted |
| NFR-304 | Files changed outside Muse (Finder, Rekordbox, a tag editor) do not corrupt the cache; the next scan reflects disk. | Accepted |
| NFR-305 | Library domain logic (Effect) and native identity/audio have automated tests that run in CI on every PR. UI is tested as needed. | Accepted |

## File ownership and portability (NFR-4xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-401 | The vault makes sense in Finder without Muse: rooms are folders, files are named by the filename pattern, tags and art are embedded. | Accepted |
| NFR-402 | Copying the vault folder (including `.muse/`) to another location or Mac and opening it in Muse restores tracks, rooms, processed state, and custom fields for every file inside the vault. | Accepted |
| NFR-406 | The DJ-library folder may be outside the vault (ADR-0015). Custom metadata for its tracks stays in the vault's `.muse/`, keyed by identity, but a vault copy does not carry audio files stored outside the vault. | Accepted |
| NFR-403 | Standard tags are written in formats other tools (including Rekordbox) read without Muse. | Accepted |
| NFR-404 | `.muse/` is plain, hand-editable YAML. | Accepted |
| NFR-405 | Muse needs no account, server, or network connection. Only in-app downloads (yt-dlp) use the network. | Accepted |

## Platforms (NFR-5xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-501 | macOS is the first and primary platform. | Accepted — see OQ-N501 |
| NFR-502 | Linux is a supported target (gpuix on Vulkan), not the first ship. Code does not use Mac-only APIs outside a native platform layer that a Linux build can replace. | Accepted |
| NFR-503 | Windows is not supported. No Windows builds, CI, or fixes, even if the toolkit could build it. | Accepted |

## UI quality bar (NFR-6xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-601 | The UI is performant, reliable, beautiful, delightful, and simple, as if a senior design engineer built it by hand. A screen that works but feels like Crates does not pass. Acceptance is by product-owner review. | Accepted — see OQ-N601 |
| NFR-602 | UI is built from gpuix primitives wrapped as local styled components (`components/ui/...`) with variant props. No Tailwind, npm `shadcn/ui`, or DOM. | Accepted |
| NFR-603 | React drives UI only. Library rules live in the Effect domain; audio and identity live in Rust. | Accepted |

## Packaging and distribution (NFR-7xx)

| ID | Requirement | Status |
| --- | --- | --- |
| NFR-701 | Muse ships to DJ friends as a private Mac `.dmg`. The first builds are unsigned and not notarized. | Accepted |
| NFR-702 | v1 does not require Homebrew, an app store, or auto-update. | Accepted |
| NFR-703 | Phase `later`: the `.dmg` is code-signed and notarized. | Proposed |

---

## Open questions

| ID | Question | Affects |
| --- | --- | --- |
| OQ-N101 | What are the pass/fail numbers for "responsive" at 10,000+ tracks (e.g. frame time while scrolling, search latency, cold-open time, full cache rebuild time)? What reference Mac? | NFR-101, NFR-103 |
| OQ-N501 | Minimum macOS version, and Apple Silicon only or Intel too? | NFR-501, NFR-701 |
| OQ-N601 | Is there any measurable part of the UI bar (frame rate, input latency, animation rules), or is it review-only? | NFR-601 |
