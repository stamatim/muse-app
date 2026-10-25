//! Hi-fi playback and visualizer analysis.
//!
//! React drives transport. This crate owns decode, output (Core Audio via cpal
//! on macOS, ALSA on Linux), and spectrum/waveform analysis.

mod decode;
mod engine;
mod output;
mod peaks;
mod visualizer;

pub use engine::{map_channels, resample_interleaved, Player, Snapshot, TrackInfo};
pub use peaks::{
    cache_key, extract_file_peaks, fold_peaks, peaks_cache_dir, FilePeaks, PeakExtractor, PeakView,
    FILE_PEAK_BUCKETS,
};
pub use visualizer::{VisFrame, Visualizer, SPECTRUM_BINS, WAVE_POINTS};

#[derive(Debug, thiserror::Error)]
pub enum PlayerError {
    #[error("unplayable: {0}")]
    Unplayable(String),
    #[error("seek: {0}")]
    Seek(String),
    #[error("cancelled")]
    Cancelled,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    fn sine_wav(path: &std::path::Path, freq: f64, seconds: f64, sample_rate: u32) {
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
            let amp = (sample * 0.5 * 32767.0).round() as i16;
            data.extend_from_slice(&amp.to_le_bytes());
        }
        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        let chunk_size = (36 + data.len()) as u32;
        header[4..8].copy_from_slice(&chunk_size.to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&1u16.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        let byte_rate = sample_rate * 2;
        header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
        header[32..34].copy_from_slice(&2u16.to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
        let mut file = std::fs::File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    #[test]
    fn load_play_seek_and_visualizer() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("tone.wav");
        sine_wav(&path, 440.0, 1.2, 44100);
        let player = Player::start();
        let info = player.load(path.to_str().unwrap()).unwrap();
        assert_eq!(info.sample_rate, 44100);
        assert_eq!(info.channels, 1);
        assert!(info.duration_secs > 1.0);
        player.consume(4410);
        let snap = player.snapshot();
        assert!((snap.position_secs - 0.1).abs() < 0.04);
        assert!(snap.visualizer.spectrum.iter().any(|v| *v > 0.05));
        player.seek(0.6).unwrap();
        let snap = player.snapshot();
        assert!((snap.position_secs - 0.6).abs() < 0.05);
        player.play().unwrap();
        assert!(player.snapshot().playing);
        player.pause();
        assert!(!player.snapshot().playing);
        player.set_speed(2.0);
        player.seek(0.0).unwrap();
        player.consume(4410);
        let snap = player.snapshot();
        assert!((snap.speed - 2.0).abs() < 0.01);
        assert!((snap.position_secs - 0.2).abs() < 0.05);
        player.shutdown();
    }

    #[test]
    fn resample_identity_when_rates_match() {
        let samples = vec![0.0, 0.5, 1.0, 0.5];
        assert_eq!(resample_interleaved(&samples, 1, 44100, 44100), samples);
    }

    #[test]
    fn mono_to_stereo_duplicates() {
        let mapped = map_channels(&[0.25, -0.5], 1, 2);
        assert_eq!(mapped, vec![0.25, 0.25, -0.5, -0.5]);
    }

    fn silent_player() -> Player {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        Player::start()
    }

    fn tone(seconds: f64) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempdir().unwrap();
        let path = dir.path().join("tone.wav");
        sine_wav(&path, 440.0, seconds, 44100);
        (dir, path)
    }

    fn fill_until_end(player: &Player, chunk: usize, steps: usize) {
        for _ in 0..steps {
            if !player.snapshot().playing && player.snapshot().ended {
                return;
            }
            player.fill_output(chunk);
        }
    }

    #[test]
    fn fill_path_speed_reaches_end() {
        let (_dir, path) = tone(0.4);
        let player = silent_player();
        let info = player.load(path.to_str().unwrap()).unwrap();
        assert!((info.duration_secs - 0.4).abs() < 0.02);

        player.set_speed(2.0);
        player.fill_output(8820);
        player.fill_output(1024);
        let snap = player.snapshot();
        assert!((snap.speed - 2.0).abs() < 0.01);
        assert!(
            snap.ended,
            "2x should end after ~0.2s of output; pos={} dur={} playing={}",
            snap.position_secs, snap.duration_secs, snap.playing
        );
        assert!(!snap.playing);
        assert!(
            (snap.position_secs - snap.duration_secs).abs() < 0.05
                || snap.position_secs >= snap.duration_secs - 0.05
        );

        player.seek(0.0).unwrap();
        player.set_speed(0.5);
        player.fill_output(35_280);
        player.fill_output(2048);
        let half = player.snapshot();
        assert!(
            half.ended,
            "0.5x should end after ~0.8s of output; pos={} dur={} playing={}",
            half.position_secs, half.duration_secs, half.playing
        );
        assert!(!half.playing);
        player.shutdown();
    }

    #[test]
    fn fill_path_speed_change_has_no_position_jump() {
        let (_dir, path) = tone(1.2);
        let player = silent_player();
        player.load(path.to_str().unwrap()).unwrap();
        player.fill_output(4410);
        let before = player.snapshot().position_secs;
        assert!((before - 0.1).abs() < 0.04);
        player.set_speed(2.0);
        let after = player.snapshot().position_secs;
        assert!(
            (after - before).abs() < 0.02,
            "speed change jumped playhead from {before} to {after}"
        );
        player.fill_output(4410);
        let continued = player.snapshot().position_secs;
        assert!(
            continued > after + 0.12,
            "2x after change should advance ~0.2s from {after}, got {continued}"
        );
        assert!(continued < after + 0.28);
        player.shutdown();
    }

    #[test]
    fn fill_path_unknown_duration_ends_at_eof() {
        let (_dir, path) = tone(0.25);
        let player = silent_player();
        player.load(path.to_str().unwrap()).unwrap();
        player.override_duration_secs(0.0);
        assert_eq!(player.snapshot().duration_secs, 0.0);
        fill_until_end(&player, 4096, 40);
        let snap = player.snapshot();
        assert!(
            snap.ended && !snap.playing,
            "zero-duration track should end at EOF; pos={} ended={} playing={}",
            snap.position_secs,
            snap.ended,
            snap.playing
        );
        assert!(snap.position_secs > 0.15);
        player.shutdown();
    }

    #[test]
    fn fill_path_play_after_end_restarts_from_zero() {
        let (_dir, path) = tone(0.25);
        let player = silent_player();
        player.load(path.to_str().unwrap()).unwrap();
        fill_until_end(&player, 4096, 40);
        let ended = player.snapshot();
        assert!(ended.ended && !ended.playing);
        assert!(ended.position_secs > 0.2);

        player.play().unwrap();
        let restarted = player.snapshot();
        assert!(restarted.playing);
        assert!(!restarted.ended);
        assert!(
            restarted.position_secs < 0.04,
            "Play after end should seek to 0, got {}",
            restarted.position_secs
        );
        player.fill_output(4410);
        let moving = player.snapshot();
        assert!(moving.position_secs > 0.06);
        assert!(moving.position_secs < 0.16);
        player.shutdown();
    }

    #[test]
    fn request_load_exposes_loading_and_skips_fft_when_disabled() {
        let (_dir, path) = tone(0.4);
        let player = silent_player();
        player.request_load(path.to_str().unwrap());
        let loading = player.snapshot();
        assert!(loading.loading || loading.path.is_some());
        // Blocking load finishes the same file so later asserts are stable.
        player.load(path.to_str().unwrap()).unwrap();
        assert!(!player.snapshot().loading);

        player.fill_output(4410);
        player.set_visualizer_enabled(true);
        let live = player.snapshot();
        assert!(live.visualizer.spectrum.iter().any(|v| *v > 0.05));
        player.set_visualizer_enabled(false);
        let skipped = player.snapshot();
        assert!(skipped.visualizer.spectrum.iter().all(|v| *v == 0.0));
        player.shutdown();
    }
}
