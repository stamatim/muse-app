# Playback

The player bar is a two-row chrome: now-playing (art, title, artist) on the left, transport + a wide seek in the center, utilities on the right. Play is 40px; every other control is 32px. The seek maps window `x` onto the track’s painted bounds, captures the drag on the window overlay, throttles live seeks, and commits on release. Elapsed sits left of the bar; remaining is `-m:ss` on the right; hover shows the absolute time.

The `1×` chip (32px) sits after volume. Click cycles `0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 0.5`. Shift-click or Home on the focused chip resets to `1×`. ← / → on the chip step. The value is stored in `settings.json` as `playbackSpeed`. Queue and inspector toggles live on the right; shuffle and repeat sit with transport.

## Pitch

The Rust engine has **no WSOLA / phase vocoder**. Speed is linear resampling: at 2× the decoder is treated as twice the file rate, so the file is consumed twice as fast and **pitch rises with speed**. Slowing down drops pitch. There is no “preserve pitch” path until a time-stretch is added to `crates/player`.

## Position and speed

Position and the seek bar stay in **source seconds**, so 2× still shows the same duration and the playhead reaches the end in half the wall-clock time. The output callback (`output::fill`) and the silent test consume path both advance `position_frames` by `output_frames × speed` (with a fractional carry) so 0.5× and 2× meet the true end.

Changing speed drains the resampled ring so the new rate takes effect immediately, then **re-seeks the decoder to the current playhead**. That avoids skipping the queued audio (~4s at `RING_CAP`) or leaving position permanently behind the decoder.

## End of track

A track ends when either:

- `duration > 0` and position reaches duration, or
- the decoder hits EOF **and** the ring buffer has drained.

Unknown or overestimated duration still ends. `snapshot().ended` is set on that edge so the queue can auto-advance even when `durationSecs` is 0. Play after end seeks to 0 and starts again; it does not sit silent on a Pause icon.

## Load

`NativePlayer.load` still blocks (tests / callers that need `TrackInfo`). The UI uses `beginLoad`, which returns immediately and exposes `snapshot().loading`. `Play` while a load is in flight is remembered and starts when that generation of the load completes. A newer `beginLoad` supersedes an in-flight open so a fast click-through does not play the wrong file.

## Visualizer

`snapshot()` runs the FFT only when the visualizer is enabled (`setVisualizerEnabled`). The now-playing card turns it on while expanded; the 33ms poll skips the analyze/tap clone otherwise. The audio callback also skips the tap lock when analysis is off.
