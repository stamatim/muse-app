//! Seek mapping, drag state, and peak-bar paint helpers.
//!
//! Ports `apps/desktop/src/scrubber.ts` and `file-peaks.ts`. Pointer math uses
//! the painted track bounds, not chrome insets.

use crate::space::HIT_TARGET;

pub const FILE_PEAK_BARS: usize = 80;
pub const SEEK_THROTTLE_MS: u128 = 50;
pub const SEEK_HIT: f32 = HIT_TARGET;
pub const SEEK_TRACK: f32 = 6.0;
pub const PLAYHEAD: f32 = 2.0;
const USABLE_EPS: f32 = 0.01;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScrubBounds {
    pub left: f32,
    pub width: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DragPhase {
    Idle,
    Dragging,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DragState {
    pub phase: DragPhase,
    pub ratio: Option<f64>,
    pub last_seek_at: u128,
}

impl Default for DragState {
    fn default() -> Self {
        Self {
            phase: DragPhase::Idle,
            ratio: None,
            last_seek_at: 0,
        }
    }
}

/// `(pointer.x - bounds.left) / bounds.width`, clamped to 0…1.
pub fn ratio_from_pointer(x: f32, bounds: ScrubBounds) -> f64 {
    if !x.is_finite() || bounds.width <= 0.0 {
        return 0.0;
    }
    ((x - bounds.left) / bounds.width).clamp(0.0, 1.0) as f64
}

pub fn begin_drag(ratio: f64, now: u128) -> DragState {
    DragState {
        phase: DragPhase::Dragging,
        ratio: Some(ratio),
        last_seek_at: now,
    }
}

pub fn move_drag(state: DragState, ratio: f64, now: u128, gap: u128) -> (DragState, bool) {
    let seek = now.saturating_sub(state.last_seek_at) >= gap;
    (
        DragState {
            phase: DragPhase::Dragging,
            ratio: Some(ratio),
            last_seek_at: if seek { now } else { state.last_seek_at },
        },
        seek,
    )
}

pub fn end_drag(state: DragState) -> (Option<f64>, bool) {
    (
        state.ratio,
        state.phase == DragPhase::Dragging && state.ratio.is_some(),
    )
}

pub fn display_ratio(drag: Option<f64>, hover: Option<f64>, progress: f64) -> f64 {
    drag.or(hover).unwrap_or(progress)
}

pub fn ignore_playback_tick(phase: DragPhase) -> bool {
    phase == DragPhase::Dragging
}

pub fn has_usable_peaks(peaks: Option<&[f32]>) -> bool {
    peaks.is_some_and(|peaks| {
        !peaks.is_empty() && peaks.iter().any(|value| value.abs() > USABLE_EPS)
    })
}

pub fn downsample_file_peaks(peaks: &[f32], bars: usize) -> Vec<f32> {
    muse_player::fold_peaks(peaks, bars)
}

pub fn bar_played(index: usize, count: usize, progress: f64) -> bool {
    if count == 0 {
        return false;
    }
    (index as f64 + 0.5) / count as f64 <= progress.clamp(0.0, 1.0)
}

pub fn waveform_paint_mode(
    peaks: Option<&[f32]>,
    path: Option<&str>,
    peaks_path: Option<&str>,
) -> &'static str {
    match (path, peaks_path) {
        (Some(path), Some(peaks_path)) if path == peaks_path => {
            if has_usable_peaks(peaks) {
                "peaks"
            } else {
                "solid"
            }
        }
        _ => "solid",
    }
}

pub fn peaks_for_path<'a>(
    path: Option<&str>,
    peaks_path: Option<&str>,
    peaks: Option<&'a [f32]>,
) -> Option<&'a [f32]> {
    if waveform_paint_mode(peaks, path, peaks_path) == "peaks" {
        peaks
    } else {
        None
    }
}

#[allow(dead_code)]
pub fn tooltip_left(ratio: f64, track_width: f32, tooltip_width: f32) -> f32 {
    let center = ratio as f32 * track_width;
    (center - tooltip_width / 2.0)
        .max(0.0)
        .min((track_width - tooltip_width).max(0.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_window_x_against_painted_bounds() {
        let bounds = ScrubBounds {
            left: 400.0,
            width: 200.0,
        };
        assert_eq!(ratio_from_pointer(400.0, bounds), 0.0);
        assert_eq!(ratio_from_pointer(500.0, bounds), 0.5);
        assert_eq!(ratio_from_pointer(600.0, bounds), 1.0);
        assert_eq!(ratio_from_pointer(0.0, bounds), 0.0);
        assert_eq!(ratio_from_pointer(900.0, bounds), 1.0);
    }

    #[test]
    fn press_seeks_immediately_moves_throttle_release_commits() {
        let start = begin_drag(0.25, 1000);
        assert_eq!(start.phase, DragPhase::Dragging);
        assert!(ignore_playback_tick(start.phase));
        assert_eq!(display_ratio(start.ratio, Some(0.1), 0.8), 0.25);

        let (early_state, early_seek) = move_drag(start, 0.4, 1020, SEEK_THROTTLE_MS);
        assert!(!early_seek);
        assert_eq!(early_state.ratio, Some(0.4));
        assert_eq!(display_ratio(early_state.ratio, None, 0.9), 0.4);

        let (later_state, later_seek) =
            move_drag(early_state, 0.7, 1000 + SEEK_THROTTLE_MS, SEEK_THROTTLE_MS);
        assert!(later_seek);
        assert_eq!(later_state.last_seek_at, 1000 + SEEK_THROTTLE_MS);

        let (ratio, seek) = end_drag(later_state);
        assert!(seek);
        assert_eq!(ratio, Some(0.7));
        assert!(!ignore_playback_tick(DragPhase::Idle));
    }

    #[test]
    fn downsamples_by_taking_the_max_of_each_bucket() {
        assert_eq!(
            downsample_file_peaks(&[0.1, 0.8, 0.2, 0.4], 2),
            vec![0.8, 0.4]
        );
        assert_eq!(downsample_file_peaks(&[0.5, 0.25], 2), vec![0.5, 0.25]);
        assert_eq!(downsample_file_peaks(&[], 4), vec![0.0, 0.0, 0.0, 0.0]);
        assert_eq!(downsample_file_peaks(&[0.5], 4), vec![0.5, 0.5, 0.5, 0.5]);
        assert!(downsample_file_peaks(&[0.2, 0.4], 0).is_empty());
        let peaks: Vec<f32> = (0..256)
            .map(|i| if i % 2 == 1 { 0.9 } else { 0.1 })
            .collect();
        assert_eq!(
            downsample_file_peaks(&peaks, FILE_PEAK_BARS).len(),
            FILE_PEAK_BARS
        );
    }

    #[test]
    fn falls_back_to_the_solid_bar_while_peaks_load_or_miss() {
        assert_eq!(waveform_paint_mode(None, Some("/a"), None), "solid");
        assert_eq!(waveform_paint_mode(None, Some("/a"), Some("/a")), "solid");
        assert_eq!(
            waveform_paint_mode(Some(&[]), Some("/a"), Some("/a")),
            "solid"
        );
        assert_eq!(
            waveform_paint_mode(Some(&[0.0, 0.0, 0.0]), Some("/a"), Some("/a")),
            "solid"
        );
        assert_eq!(
            waveform_paint_mode(Some(&[0.4, 0.2]), Some("/a"), Some("/b")),
            "solid"
        );
        assert_eq!(
            waveform_paint_mode(Some(&[0.4, 0.2]), Some("/a"), Some("/a")),
            "peaks"
        );
        assert!(!has_usable_peaks(None));
        assert!(!has_usable_peaks(Some(&[0.0, 0.0])));
        assert!(has_usable_peaks(Some(&[0.0, 0.2])));
        assert_eq!(
            peaks_for_path(Some("/a"), Some("/a"), Some(&[0.3])),
            Some(&[0.3][..])
        );
        assert!(peaks_for_path(Some("/a"), Some("/b"), Some(&[0.3])).is_none());
    }

    #[test]
    fn played_bars_sit_at_or_before_the_playhead() {
        assert!(!bar_played(0, 4, 0.0));
        assert!(bar_played(0, 4, 0.25));
        assert!(!bar_played(1, 4, 0.25));
        assert!(bar_played(1, 4, 0.5));
        assert!(bar_played(3, 4, 1.0));
        assert!(!bar_played(0, 0, 0.5));
    }

    #[test]
    fn tooltip_stays_inside_the_track() {
        assert_eq!(tooltip_left(0.0, 200.0, 52.0), 0.0);
        assert_eq!(tooltip_left(1.0, 200.0, 52.0), 148.0);
        assert_eq!(tooltip_left(0.5, 200.0, 52.0), 74.0);
    }
}
