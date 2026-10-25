//! Hi-fi playback and visualizer analysis.
//!
//! React drives transport. This crate owns decode, output (Core Audio via cpal
//! on macOS, ALSA on Linux), and spectrum/waveform analysis.

mod decode;
mod engine;
mod output;
mod peaks;
mod ring;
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
        assert!(snap.visualizer.spectrum.iter().all(|v| *v == 0.0));
        let snap = player.snapshot_vis(true);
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

    fn fill_until_ended(player: &Player, chunk: usize) -> Snapshot {
        let mut snap = player.snapshot();
        for _ in 0..64 {
            player.fill_output(chunk);
            snap = player.snapshot();
            if snap.ended {
                return snap;
            }
        }
        snap
    }

    #[test]
    fn fill_path_position_reaches_end_at_half_and_double_speed() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("end.wav");
        sine_wav(&path, 440.0, 0.4, 44100);
        for speed in [0.5f32, 1.0, 2.0] {
            let player = Player::start();
            let info = player.load(path.to_str().unwrap()).unwrap();
            player.set_speed(speed);
            let snap = fill_until_ended(&player, 8192);
            assert!(snap.ended, "speed {speed} should end via output fill");
            assert!(!snap.playing);
            assert!(
                (snap.position_secs - info.duration_secs).abs() < 0.06,
                "speed {speed}: position {} vs duration {}",
                snap.position_secs,
                info.duration_secs
            );
            player.shutdown();
        }
    }

    #[test]
    fn fill_path_speed_change_does_not_skip_audio() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("mid.wav");
        sine_wav(&path, 330.0, 2.0, 44100);
        let player = Player::start();
        player.load(path.to_str().unwrap()).unwrap();
        player.fill_output(4410);
        let before = player.snapshot();
        assert!((before.position_secs - 0.1).abs() < 0.04);
        player.set_speed(2.0);
        player.fill_output(4410);
        let after = player.snapshot();
        assert!(!after.ended, "speed change must not jump to EOF");
        assert!(
            after.position_secs > before.position_secs + 0.12,
            "should keep playing from {} but was {}",
            before.position_secs,
            after.position_secs
        );
        assert!(
            after.position_secs < 0.45,
            "queued audio was skipped; position jumped to {}",
            after.position_secs
        );
        player.shutdown();
    }

    #[test]
    fn fill_path_unknown_duration_ends_at_eof() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("nodur.wav");
        sine_wav(&path, 220.0, 0.35, 44100);
        let player = Player::start();
        let info = player.load(path.to_str().unwrap()).unwrap();
        player.override_duration_frames(0);
        let snap = fill_until_ended(&player, 8192);
        assert!(snap.ended);
        assert!(!snap.playing);
        assert!(
            snap.position_secs > info.duration_secs * 0.8,
            "ended too early at {}",
            snap.position_secs
        );
        assert!(
            snap.duration_secs > 0.0,
            "EOF should publish the discovered duration"
        );
        player.shutdown();
    }

    #[test]
    fn fill_path_play_after_end_restarts() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("again.wav");
        sine_wav(&path, 440.0, 0.3, 44100);
        let player = Player::start();
        player.load(path.to_str().unwrap()).unwrap();
        let ended = fill_until_ended(&player, 8192);
        assert!(ended.ended);
        player.play().unwrap();
        let playing = player.snapshot();
        assert!(playing.playing);
        assert!(!playing.ended);
        assert!(playing.position_secs < 0.05);
        player.fill_output(4410);
        let again = player.snapshot();
        assert!(again.position_secs > 0.05);
        assert!(!again.ended);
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
}
