//! Acoustic identity for Muse.
//!
//! Rust decides whether two files are the same work: same decoded audio,
//! independent of name, store, or container. Effect decides what to do with a match.

mod aiff;
mod convert;
mod decode;
mod fingerprint;
mod tags;

pub use convert::convert_wav_to_aiff;
pub use tags::{read_cover, read_tags, remove_cover, write_cover, write_tags, AudioTags, CoverArt};

use sha2::{Digest, Sha256};

pub use decode::AudioInfo;
pub use fingerprint::similarity;

#[derive(Debug, thiserror::Error)]
pub enum IdentityError {
    #[error("unplayable: {0}")]
    Unplayable(String),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("tags: {0}")]
    Tags(String),
    #[error("convert: {0}")]
    Convert(String),
}

#[derive(Debug, Clone)]
pub struct ProbeResult {
    pub playable: bool,
    pub unplayable_reason: Option<String>,
    pub pcm_sha256: Option<String>,
    pub fingerprint: Vec<u32>,
    pub identity_hint: String,
    pub format: String,
    pub codec: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub bits_per_sample: u32,
    pub duration_secs: f64,
    pub tags: AudioTags,
}

/// Probe a file: decode for identity, read embedded tags. Decode failure is unplayable.
pub fn probe(path: &str) -> ProbeResult {
    let tags = tags::read_tags(path).unwrap_or_default();
    match decode::decode_pcm(path) {
        Ok(audio) => {
            let fingerprint = fingerprint::fingerprint(&audio);
            let identity_hint = identity_hint(&audio.pcm_sha256, &fingerprint);
            ProbeResult {
                playable: audio.frame_count > 0,
                unplayable_reason: if audio.frame_count == 0 {
                    Some("no audio frames".into())
                } else {
                    None
                },
                pcm_sha256: Some(audio.pcm_sha256),
                fingerprint,
                identity_hint,
                format: audio.format,
                codec: audio.codec,
                sample_rate: audio.sample_rate,
                channels: audio.channels,
                bits_per_sample: audio.bits_per_sample,
                duration_secs: audio.duration_secs,
                tags,
            }
        }
        Err(err) => ProbeResult {
            playable: false,
            unplayable_reason: Some(err.to_string()),
            pcm_sha256: None,
            fingerprint: Vec::new(),
            identity_hint: String::new(),
            format: format_from_path(path),
            codec: String::new(),
            sample_rate: 0,
            channels: 0,
            bits_per_sample: 0,
            duration_secs: 0.0,
            tags,
        },
    }
}

pub fn same_work(a: &ProbeResult, b: &ProbeResult) -> bool {
    if !a.playable || !b.playable {
        return false;
    }
    if let (Some(x), Some(y)) = (&a.pcm_sha256, &b.pcm_sha256) {
        if x == y {
            return true;
        }
    }
    similarity(&a.fingerprint, &b.fingerprint) >= SAME_WORK_THRESHOLD
}

pub const SAME_WORK_THRESHOLD: f64 = 0.85;

pub fn identity_hint(pcm_sha256: &str, fingerprint: &[u32]) -> String {
    if !fingerprint.is_empty() {
        let mut hasher = Sha256::new();
        for value in fingerprint {
            hasher.update(value.to_le_bytes());
        }
        return hex_lower(&hasher.finalize());
    }
    pcm_sha256.to_string()
}

pub fn format_from_path(path: &str) -> String {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("unknown")
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "m4a" | "aac" => "m4a".into(),
        "aif" | "aiff" => "aiff".into(),
        "opus" | "ogg" => "ogg".into(),
        other => other.into(),
    }
}

fn hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::file::{AudioFile, TaggedFileExt};
    use std::io::Write;
    use tempfile::tempdir;

    fn sine_wav(path: &std::path::Path, freq: f64, seconds: f64, sample_rate: u32) {
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
            let amp = (sample * 0.4 * 32767.0).round() as i16;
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
    fn same_decoded_wavs_are_the_same_work() {
        let dir = tempdir().unwrap();
        let a = dir.path().join("a.wav");
        let b = dir.path().join("copy.wav");
        sine_wav(&a, 220.0, 1.5, 44100);
        std::fs::copy(&a, &b).unwrap();
        let pa = probe(a.to_str().unwrap());
        let pb = probe(b.to_str().unwrap());
        assert!(pa.playable);
        assert!(pb.playable);
        assert_eq!(pa.pcm_sha256, pb.pcm_sha256);
        assert!(same_work(&pa, &pb));
        assert_eq!(pa.format, "wav");
    }

    #[test]
    fn different_tones_are_different_works() {
        let dir = tempdir().unwrap();
        let a = dir.path().join("low.wav");
        let b = dir.path().join("high.wav");
        sine_wav(&a, 220.0, 1.5, 44100);
        sine_wav(&b, 880.0, 1.5, 44100);
        let pa = probe(a.to_str().unwrap());
        let pb = probe(b.to_str().unwrap());
        assert!(!same_work(&pa, &pb));
    }

    #[test]
    fn garbage_file_is_unplayable() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("nope.wav");
        std::fs::write(&path, b"not audio").unwrap();
        let probed = probe(path.to_str().unwrap());
        assert!(!probed.playable);
        assert!(probed.unplayable_reason.is_some());
    }

    #[test]
    fn tags_round_trip_on_wav() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("tagged.wav");
        sine_wav(&path, 440.0, 1.0, 44100);
        let p = path.to_str().unwrap();
        write_tags(
            p,
            &AudioTags {
                title: Some("Night Bus".into()),
                artist: Some("Muse Test".into()),
                album_artist: Some("Muse Test".into()),
                album: Some("Demos".into()),
                date: Some("2026".into()),
                track_number: Some("3".into()),
                genres: Some("minimal, techno".into()),
                remixer: Some("A Friend".into()),
                label: Some("Workshop".into()),
                isrc: None,
                catalog_number: None,
                bpm: None,
                key: None,
                has_cover: false,
            },
        )
        .unwrap();
        let read = read_tags(p).unwrap();
        assert_eq!(read.title.as_deref(), Some("Night Bus"));
        assert_eq!(read.artist.as_deref(), Some("Muse Test"));
        assert_eq!(read.album.as_deref(), Some("Demos"));
        assert_eq!(read.genres.as_deref(), Some("minimal, techno"));
        assert_eq!(read.remixer.as_deref(), Some("A Friend"));
        assert_eq!(read.label.as_deref(), Some("Workshop"));
    }

    #[test]
    fn reads_bpm_and_initial_key_from_embedded_tags() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("keyed.wav");
        sine_wav(&path, 440.0, 1.0, 44100);
        let p = path.to_str().unwrap();
        write_tags(
            p,
            &AudioTags {
                title: Some("Keyed".into()),
                ..AudioTags::default()
            },
        )
        .unwrap();
        let mut tagged = lofty::probe::Probe::open(p).unwrap().read().unwrap();
        let tag = tagged.primary_tag_mut().expect("primary tag");
        tag.insert_text(lofty::tag::ItemKey::IntegerBpm, "128".into());
        tag.insert_text(lofty::tag::ItemKey::Bpm, "128.0".into());
        tag.insert_text(lofty::tag::ItemKey::InitialKey, "8A".into());
        tagged
            .save_to_path(p, lofty::config::WriteOptions::default())
            .unwrap();
        let read = read_tags(p).unwrap();
        assert!(
            read.bpm.as_deref() == Some("128") || read.bpm.as_deref() == Some("128.0"),
            "bpm={:?}",
            read.bpm
        );
        assert_eq!(read.key.as_deref(), Some("8A"));
    }
}
