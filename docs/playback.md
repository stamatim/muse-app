# Playback speed

The player bar is a two-row chrome: now-playing (art, title, artist) on the left, transport + a wide seek in the center, utilities on the right. Play is 40px; every other control is 32px. The seek maps window `x` onto the track’s painted bounds, captures the drag on the window overlay, throttles live seeks, and commits on release. Elapsed sits left of the bar; remaining is `-m:ss` on the right; hover shows the absolute time.

The `1×` chip (32px) sits after volume. Click cycles `0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 0.5`. Shift-click or Home on the focused chip resets to `1×`. ← / → on the chip step. The value is stored in `settings.json` as `playbackSpeed`. Queue and inspector toggles live on the right; shuffle and repeat sit with transport.

## Pitch

The Rust engine has **no WSOLA / phase vocoder**. Speed is linear resampling: at 2× the decoder is treated as twice the file rate, so the file is consumed twice as fast and **pitch rises with speed**. Slowing down drops pitch. There is no “preserve pitch” path until a time-stretch is added to `crates/player`.

Position and the seek bar stay in source seconds, so 2× still shows the same duration and the playhead reaches the end in half the wall-clock time. The output callback advances `position_frames` by `output_frames × speed` (with a residual so 0.5× does not lose frames).

## Speed changes

Queued samples are already resampled at the previous speed. `SetSpeed` re-seeks the decoder to the current playhead and drops that queue so the next buffers are decoded at the new rate. Draining without a re-seek would skip the queued audio (up to the 384k-sample ring).

## End of track

The engine reports ended when either:

- advertised duration is known and `position >= duration`, or
- the decoder hits EOF and the output ring drains.

Unknown or overestimated duration therefore still stops. On EOF the discovered length is written back to `duration_frames` so the UI can see a real duration. `Play` after end seeks to 0 before starting output; otherwise the decoder is already at EOF and play looks active but is silent.

## Load

`NativePlayer.load` is a synchronous native call with a 30s timeout and will stall the UI. The desktop UI loads through `loadAsync` / `playPathAsync` / `tryPlayPathAsync` in `player-runtime.ts`. Concurrent loads are generation-gated so only the latest request may start playback or overwrite now-playing. A pending path is exposed on `takeSnapshot()` as `loading` / `pendingPath` so the title can switch immediately.

## Snapshot / visualizer

`snapshot()` is transport-only. The FFT runs only when the caller requests it (`snapshot(true)` or `takeSnapshot({ visualizer: true })`). The 33ms player-bar poll should pass the flag only while the now-playing card (and its spectrum) is open.

## Output thread

The cpal callback pops a preallocated scratch buffer from a lock-free `AtomicU32` SPSC ring (`crates/player/src/ring.rs`). It does not allocate per buffer and does not take the decoder lock.

The ring holds 384k interleaved samples — 4.0 s of stereo 48 kHz, about 4.35 s at 44.1 k. The decode thread must never drop a mapped chunk when the ring is only partly free: leftovers go to `pending_out` and wait for space. Dropping the tail (the old `free < 1024` sample check vs a 1024-frame stereo decode) kept pitch but skipped every other chunk, so tracks ran ~2× starting about 5 s in. Re-applying the same speed value does not seek or drain.

## Core Audio

macOS CoreAudio / cpal 0.15 is unreliable if the stream asks for the file rate or the first supported range (often mono, or `with_max_sample_rate()` = 96 kHz). The device can start at the current hardware format and then switch; a 1↔2 channel flip also sounds like ~2×. The engine pins the **default device rate and channel count** and resamples to that. It does not re-read `default_output_config` after the stream is open.
