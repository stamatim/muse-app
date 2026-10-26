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
pub use output::pick_device_format;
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
        sine_wav_ch(path, freq, seconds, sample_rate, 1);
    }

    fn sine_wav_ch(
        path: &std::path::Path,
        freq: f64,
        seconds: f64,
        sample_rate: u32,
        channels: u16,
    ) {
        let channels = channels.max(1);
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2 * channels as usize);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
            let amp = (sample * 0.5 * 32767.0).round() as i16;
            for _ in 0..channels {
                data.extend_from_slice(&amp.to_le_bytes());
            }
        }
        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        let chunk_size = (36 + data.len()) as u32;
        header[4..8].copy_from_slice(&chunk_size.to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&channels.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        let byte_rate = sample_rate * channels as u32 * 2;
        header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
        header[32..34].copy_from_slice(&(channels * 2).to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
        let mut file = std::fs::File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    fn output_frames_until_ended(player: &Player, chunk: usize) -> (usize, Snapshot) {
        let mut frames = 0usize;
        let mut snap = player.snapshot();
        for _ in 0..16_384 {
            player.fill_output(chunk);
            frames += chunk;
            snap = player.snapshot();
            if snap.ended {
                return (frames, snap);
            }
        }
        (frames, snap)
    }

    fn fill_output_seconds(player: &Player, seconds: f64, chunk: usize) -> usize {
        let rate = player.snapshot().output_sample_rate.max(1) as usize;
        let want = (seconds * rate as f64).round() as usize;
        let mut got = 0usize;
        while got < want {
            let n = chunk.min(want - got);
            player.fill_output(n);
            got += n;
        }
        got
    }

    fn zero_crossing_hz(samples: &[f32], channels: usize, sample_rate: u32) -> f64 {
        let channels = channels.max(1);
        if samples.len() < channels * 4 {
            return 0.0;
        }
        let mut crossings = 0usize;
        let mut prev = samples[0];
        for sample in samples.iter().step_by(channels).skip(1) {
            if (prev >= 0.0) != (*sample >= 0.0) {
                crossings += 1;
            }
            prev = *sample;
        }
        let frames = samples.len() / channels;
        crossings as f64 * 0.5 * f64::from(sample_rate) / frames as f64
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

    #[test]
    fn pick_device_format_follows_the_sink_not_the_file() {
        assert_eq!(pick_device_format(48000, 2, 44100), (48000, 2));
        assert_eq!(pick_device_format(48000, 2, 96000), (48000, 2));
        assert_eq!(pick_device_format(44100, 2, 48000), (44100, 2));
    }

    #[test]
    fn resample_into_48000_keeps_chunk_frame_counts() {
        for &(from, seconds) in &[(44100u32, 0.25), (48000, 0.25), (96000, 0.25)] {
            let in_frames = (from as f64 * seconds) as usize;
            let samples: Vec<f32> = (0..in_frames)
                .map(|i| (i as f32 / from as f32).sin())
                .collect();
            let mut produced = 0usize;
            for chunk in samples.chunks(1024) {
                produced += resample_interleaved(chunk, 1, from, 48000).len();
            }
            let expected = (in_frames as f64 * 48000.0 / from as f64).round() as usize;
            let err = (produced as i64 - expected as i64).unsigned_abs();
            assert!(
                err <= 8 + (in_frames / 512) as u64,
                "from {from}: produced {produced} expected ~{expected}"
            );
        }
    }

    #[test]
    fn decode_44100_48000_96000_into_48000_sink_keeps_frame_count() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        for &file_rate in &[44100u32, 48000, 96000] {
            let path = dir.path().join(format!("tone-{file_rate}.wav"));
            sine_wav(&path, 440.0, 1.0, file_rate);
            let player = Player::start();
            player.load(path.to_str().unwrap()).unwrap();
            player.force_output_format(48000, 1);
            assert_eq!(player.snapshot().output_sample_rate, 48000);
            let (frames, snap) = output_frames_until_ended(&player, 512);
            assert!(snap.ended, "{file_rate} Hz file should end at a 48k sink");
            assert!(
                (snap.position_secs - 1.0).abs() < 0.06,
                "{file_rate} Hz: playhead {} (want 1.0s)",
                snap.position_secs
            );
            assert!(
                (frames as i64 - 48000).unsigned_abs() < 1500,
                "{file_rate} Hz: 48k sink produced {frames} frames (want ~48000). \
                 A 2× refill drop would land near 24000."
            );
            player.shutdown();
        }
    }

    #[test]
    fn stereo_ring_refill_does_not_play_at_double_speed() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("stereo-long.wav");
        // Longer than RING_CAP samples (384k) so refill runs after the first buffers.
        sine_wav_ch(&path, 330.0, 5.0, 48000, 2);
        let player = Player::start();
        player.load(path.to_str().unwrap()).unwrap();
        player.force_output_format(48000, 2);
        let (frames, snap) = output_frames_until_ended(&player, 512);
        assert!(snap.ended);
        assert!(
            (snap.position_secs - 5.0).abs() < 0.12,
            "stereo refill playhead {} (want 5.0s)",
            snap.position_secs
        );
        assert!(
            (frames as i64 - 240_000).unsigned_abs() < 4000,
            "stereo refill produced {frames} frames (want ~240000). \
             Dropping overflow after the ring filled would finish near 120000."
        );
        player.shutdown();
    }

    #[test]
    fn second_load_leaves_only_one_active_producer() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let first = dir.path().join("first.wav");
        let second = dir.path().join("second.wav");
        sine_wav(&first, 440.0, 2.0, 48000);
        sine_wav(&second, 880.0, 0.4, 48000);
        let player = Player::start();
        player.load(first.to_str().unwrap()).unwrap();
        player.consume(64);
        assert_eq!(player.load_generation(), 1);
        assert!(
            player.queued_samples() + 64 > 0,
            "first load should start decoding"
        );

        player.load(second.to_str().unwrap()).unwrap();
        assert_eq!(player.load_generation(), 2);
        assert_eq!(
            player.snapshot().path.as_deref(),
            Some(second.to_str().unwrap())
        );
        player.force_output_format(48000, 1);
        let (frames, snap) = output_frames_until_ended(&player, 512);
        assert!(snap.ended);
        assert!(
            (snap.position_secs - 0.4).abs() < 0.08,
            "second load should play 0.4s, not leftover 2.0s audio; got {}",
            snap.position_secs
        );
        assert!(
            (frames as i64 - 19200).unsigned_abs() < 2000,
            "second load produced {frames} frames (want ~19200). \
             Two producers would keep feeding the first 2s file."
        );
        player.shutdown();
    }

    #[test]
    fn after_five_seconds_speed_stays_1x_and_pitch_does_not_double() {
        unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
        let dir = tempdir().unwrap();
        let path = dir.path().join("five-sec.wav");
        // Past the 4 s stereo-48k ring so refill runs; bug started ~5 s in.
        sine_wav_ch(&path, 440.0, 10.0, 48000, 2);
        let player = Player::start();
        player.load(path.to_str().unwrap()).unwrap();
        player.set_speed(1.0);
        player.force_output_format(48000, 2);

        fill_output_seconds(&player, 4.0, 512);
        let mid = player.snapshot();
        assert!(
            (mid.speed - 1.0).abs() < 0.01,
            "UI/engine speed at 4s: {}",
            mid.speed
        );
        assert!(
            (mid.position_secs - 4.0).abs() < 0.08,
            "4s wall clock should still be 4s of file, got {}",
            mid.position_secs
        );

        // Late 1× write from settings restore / player-bar must not skip.
        player.set_speed(1.0);
        fill_output_seconds(&player, 2.0, 512);
        let late = player.snapshot();
        assert!(!late.ended, "10s file must still be playing at 6s");
        assert!(
            (late.speed - 1.0).abs() < 0.01,
            "engine speed after 6s must stay 1× (UI shows 1×); got {}",
            late.speed
        );
        assert!(
            (late.position_secs - 6.0).abs() < 0.1,
            "after 6s of output at 1×, playhead should be ~6s, got {}. \
             Dropping refill tails keeps pitch but jumps the file ~2×.",
            late.position_secs
        );

        let hz = zero_crossing_hz(&player.tap_samples(), 2, 48000);
        assert!(
            (hz - 440.0).abs() < 40.0,
            "pitch after the 5s mark should stay 440 Hz, got {hz}. \
             A real speed/resample 2× would chipmunk to ~880 Hz."
        );

        let (rest, ended) = output_frames_until_ended(&player, 512);
        assert!(ended.ended);
        assert!(
            (ended.position_secs - 10.0).abs() < 0.15,
            "10s file should end at 10s, got {}",
            ended.position_secs
        );
        let total = 6 * 48000 + rest;
        assert!(
            (total as i64 - 480_000).unsigned_abs() < 6000,
            "1× through a 10s 48k file should emit ~480000 frames, got {total}. \
             Skipping refill tails ends near 7s / 336000 frames at the same pitch."
        );
        player.shutdown();
    }
}
