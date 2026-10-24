# Playback speed

The player bar is a two-row chrome: now-playing (art, title, artist) on the left, transport + a wide seek in the center, utilities on the right. Play is 40px; every other control is 32px. The seek maps window `x` onto the track’s painted bounds, captures the drag on the window overlay, throttles live seeks, and commits on release. Elapsed sits left of the bar; remaining is `-m:ss` on the right; hover shows the absolute time.

The `1×` chip (32px) sits after volume. Click cycles `0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 0.5`. Shift-click or Home on the focused chip resets to `1×`. ← / → on the chip step. The value is stored in `settings.json` as `playbackSpeed`. Queue and inspector toggles live on the right; shuffle and repeat sit with transport.

## Pitch

The Rust engine has **no WSOLA / phase vocoder**. Speed is linear resampling: at 2× the decoder is treated as twice the file rate, so the file is consumed twice as fast and **pitch rises with speed**. Slowing down drops pitch. There is no “preserve pitch” path until a time-stretch is added to `crates/player`.

Position and the seek bar stay in source seconds, so 2× still shows the same duration and the playhead reaches the end in half the wall-clock time.
