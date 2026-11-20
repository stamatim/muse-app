use std::path::Path;

use crate::types::ProbeSnapshot;

const LOSSLESS: &[&str] = &["wav", "aiff", "flac", "alac"];

fn present(value: Option<&str>) -> bool {
    value.map(str::trim).is_some_and(|s| !s.is_empty())
}

/// Keeper score: quality + metadata + art. Not “always keep the wav”.
pub fn keeper_score(probe: &ProbeSnapshot) -> f64 {
    let tags = &probe.tags;
    let mut score = 0.0;
    if present(tags.title.as_deref()) {
        score += 2.0;
    }
    if present(tags.artist.as_deref()) {
        score += 2.0;
    }
    if present(tags.album_artist.as_deref()) {
        score += 1.0;
    }
    if present(tags.album.as_deref()) {
        score += 1.0;
    }
    if present(tags.date.as_deref()) {
        score += 0.5;
    }
    if present(tags.genres.as_deref()) {
        score += 0.5;
    }
    if present(tags.remixer.as_deref()) {
        score += 1.0;
    }
    if present(tags.label.as_deref()) {
        score += 1.0;
    }
    if tags.has_cover {
        score += 3.0;
    }
    let codec_lossless = ["flac", "pcm", "alac", "aiff"]
        .iter()
        .any(|token| probe.codec.to_ascii_lowercase().contains(token));
    if LOSSLESS.contains(&probe.format.as_str()) || codec_lossless {
        score += 2.0;
    }
    score += (probe.sample_rate as f64 / 48_000.0).min(2.0);
    score += (probe.bits_per_sample as f64 / 16.0).min(2.0);
    score += (probe.duration_secs / 60.0).min(1.0);
    score
}

fn tag_reasons(keep: &ProbeSnapshot, drop: &ProbeSnapshot) -> Vec<&'static str> {
    let mut reasons = Vec::new();
    if keep.tags.has_cover && !drop.tags.has_cover {
        reasons.push("has cover art");
    }
    if present(keep.tags.title.as_deref()) && !present(drop.tags.title.as_deref()) {
        reasons.push("has a title");
    }
    if present(keep.tags.artist.as_deref()) && !present(drop.tags.artist.as_deref()) {
        reasons.push("has an artist");
    }
    if present(keep.tags.album.as_deref()) && !present(drop.tags.album.as_deref()) {
        reasons.push("has an album");
    }
    if keep.sample_rate > drop.sample_rate {
        reasons.push("higher sample rate");
    }
    if keep.bits_per_sample > drop.bits_per_sample {
        reasons.push("higher bit depth");
    }
    if LOSSLESS.contains(&keep.format.as_str()) && !LOSSLESS.contains(&drop.format.as_str()) {
        reasons.push("lossless encode");
    }
    reasons
}

fn basename(path: &str) -> &str {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(path)
}

/// One sentence: which file was kept, and the score reasons that decided it.
pub fn explain_keeper(keep: &ProbeSnapshot, drop: &ProbeSnapshot) -> String {
    let keep_score = keeper_score(keep);
    let drop_score = keeper_score(drop);
    let reasons = tag_reasons(keep, drop);
    let why = if reasons.is_empty() {
        "higher overall keeper score".to_string()
    } else {
        reasons.join(", ")
    };
    format!(
        "Kept {} ({}, {:.1}) over {} ({}, {:.1}): {why}.",
        basename(&keep.path),
        keep.format,
        keep_score,
        basename(&drop.path),
        drop.format,
        drop_score
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{AudioTags, ProbeSnapshot};

    fn base(overrides: impl FnOnce(&mut ProbeSnapshot)) -> ProbeSnapshot {
        let mut snap = ProbeSnapshot {
            path: "/tmp/a.wav".into(),
            playable: true,
            unplayable_reason: None,
            pcm_sha256: None,
            fingerprint: vec![1],
            identity_hint: "x".into(),
            format: "wav".into(),
            codec: "pcm".into(),
            sample_rate: 44100,
            channels: 2,
            bits_per_sample: 16,
            duration_secs: 180.0,
            tags: AudioTags::default(),
        };
        overrides(&mut snap);
        snap
    }

    #[test]
    fn does_not_always_prefer_wav_over_a_tagged_m4a_with_art() {
        let wav = base(|snap| {
            snap.path = "/tmp/a.wav".into();
            snap.format = "wav".into();
            snap.tags.title = Some("x".into());
        });
        let m4a = base(|snap| {
            snap.path = "/tmp/a.m4a".into();
            snap.format = "m4a".into();
            snap.codec = "aac".into();
            snap.tags = AudioTags {
                has_cover: true,
                title: Some("Night Bus".into()),
                artist: Some("Dusk".into()),
                album: Some("Demos".into()),
                remixer: Some("A Friend".into()),
                label: Some("Workshop".into()),
                ..AudioTags::default()
            };
        });
        assert!(keeper_score(&m4a) > keeper_score(&wav));
        let reason = explain_keeper(&m4a, &wav);
        assert!(reason.contains("Kept a.m4a"));
        assert!(reason.contains("over a.wav"));
        assert!(reason.contains("cover art"));
    }
}
