//! Playback-speed steps and player-bar clock labels (parity with `apps/desktop`).

pub const SPEED_STEPS: [f64; 7] = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
pub const DEFAULT_SPEED: f64 = 1.0;
pub const PLAYER_PLAY: f32 = 40.0;
pub const PLAYER_CONTROL: f32 = 40.0;

pub fn clamp_speed(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_SPEED;
    }
    let mut best = DEFAULT_SPEED;
    let mut delta = f64::INFINITY;
    for step in SPEED_STEPS {
        let d = (step - value).abs();
        if d < delta {
            best = step;
            delta = d;
        }
    }
    best
}

pub fn cycle_speed(value: f64) -> f64 {
    let current = clamp_speed(value);
    let index = SPEED_STEPS
        .iter()
        .position(|step| (*step - current).abs() < f64::EPSILON)
        .unwrap_or(2);
    SPEED_STEPS[(index + 1) % SPEED_STEPS.len()]
}

pub fn format_speed(value: f64) -> String {
    let speed = clamp_speed(value);
    if (speed - 1.0).abs() < f64::EPSILON {
        "1×".into()
    } else {
        format!("{speed}×")
    }
}

/// Player-bar clock: floor seconds, `0:00` when empty (not the library `—`).
pub fn format_playhead(secs: f64) -> String {
    if !secs.is_finite() || secs < 0.0 {
        return "0:00".into();
    }
    let total = secs.floor() as i64;
    let hours = total / 3600;
    let minutes = (total % 3600) / 60;
    let seconds = total % 60;
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

pub fn remaining_label(position: f64, duration: f64) -> String {
    let left = if duration > 0.0 {
        (duration - position.max(0.0)).max(0.0)
    } else {
        0.0
    };
    format!("-{}", format_playhead(left))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlayButtonState {
    Disabled,
    Idle,
    Ready,
    Playing,
}

pub fn play_button_state(loaded: bool, playing: bool, can_start: bool) -> PlayButtonState {
    if !loaded && !can_start {
        PlayButtonState::Disabled
    } else if !loaded {
        PlayButtonState::Idle
    } else if playing {
        PlayButtonState::Playing
    } else {
        PlayButtonState::Ready
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speed_cycle_matches_desktop() {
        assert_eq!(cycle_speed(1.0), 1.25);
        assert_eq!(cycle_speed(2.0), 0.5);
        assert_eq!(clamp_speed(1.24), 1.25);
        assert_eq!(format_speed(1.0), "1×");
        assert_eq!(format_speed(1.5), "1.5×");
    }

    #[test]
    fn playhead_clock() {
        assert_eq!(format_playhead(0.0), "0:00");
        assert_eq!(format_playhead(125.9), "2:05");
        assert_eq!(remaining_label(10.0, 70.0), "-1:00");
    }

    #[test]
    fn play_is_idle_until_a_track_is_loaded() {
        assert_eq!(
            play_button_state(false, false, false),
            PlayButtonState::Disabled
        );
        assert_eq!(play_button_state(false, false, true), PlayButtonState::Idle);
        assert_eq!(play_button_state(true, false, true), PlayButtonState::Ready);
        assert_eq!(
            play_button_state(true, true, true),
            PlayButtonState::Playing
        );
    }
}
