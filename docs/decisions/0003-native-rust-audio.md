# ADR-0003: Native Rust audio

Status: **Accepted**

## Decision

Playback and visualizer analysis run in native code (Rust, Core Audio on macOS). React only drives transport UI: play/pause, seek, now playing.

## Context

Hi-fi playback is a first-slice requirement. JS audio is worse for fidelity, latency, visualizer data, and memory.

## Consequences

- Audio buffers and FFT/waveform data stay out of the JS heap (NFR-202). Full-file peaks are decoded in Rust and cached on disk; JS only sees 256 downsampled buckets.
- The macOS audio backend must sit behind a layer a Linux build can replace (NFR-502).
- What "hi-fi" requires in detail is open (OQ-701).
- The engine loads one file at a time (FR-704). A play queue (FR-705) advances by loading the next path immediately; there is no second decoder for gapless preload.
