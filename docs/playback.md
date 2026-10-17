# Playback speed

The player pill has a `1×` chip (32px, same height as Sort and other chrome chips). Click cycles `0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 0.5`. Shift-click or Home on the focused chip resets to `1×`. ← / → on the chip step. The value is stored in `settings.json` as `playbackSpeed`.

## Pitch

The Rust engine has **no WSOLA / phase vocoder**. Speed is linear resampling: at 2× the decoder is treated as twice the file rate, so the file is consumed twice as fast and **pitch rises with speed**. Slowing down drops pitch. There is no “preserve pitch” path until a time-stretch is added to `crates/player`.

Position and the seek bar stay in source seconds, so 2× still shows the same duration and the playhead reaches the end in half the wall-clock time.
