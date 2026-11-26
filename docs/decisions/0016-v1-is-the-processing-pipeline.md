# ADR-0016: v1 is the processing pipeline only

Status: **Accepted** (narrows [problem-and-goals](../problem-and-goals.md); supersedes in-app ingest from G3)

## Decision

v1 of Muse is the path from arrival to rekordbox: Inbox → Enrichment → naming and duplicate checks → Processed into the Library → manual rekordbox import. Muse downloads nothing; Downtify (on the Umbrel), Beatport, and friends deliver files into per-Source Inbox subfolders. The hi-fi player, visualizer, mix graph, timed sets, and USB exports leave v1. Collection and DJ library collapse into one Library folder.

## Context

The previous app tried to be the whole workshop and did not feel good to use: slow on large lists, an unclear workflow, unpolished UI, and dev-loop friction across gpuix, gpui-kit, and napi. A smaller surface built around triaging the Inbox is the quickest route to an app the user enjoys. Downtify already downloads, so a second downloader would mean two sets of naming and tagging behavior.

## Consequences

- yt-dlp ingest and its packaging (`--fetch-yt-dlp`) are out of v1.
- ADR-0003 (native audio) and ADR-0010/0015 (DJ toggle, DJ folder outside the vault) are deferred, not deleted.
- The domain ADRs still hold: folders are the truth (0005), the cache rebuilds (0006), metadata is keyed by identity (0007), one Keeper per Work (0011), rekordbox stays the booth (0012).
