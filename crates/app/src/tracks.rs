//! Track row model and the same display rules the gpuix library uses.

use std::path::Path;

use muse_domain::{camelot_of, format_bpm, format_key, KeyNotation, Room, TrackRecord};

/// One library row, already flattened for the table and inspector.
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    pub record: TrackRecord,
}

impl Track {
    pub fn from_record(record: TrackRecord) -> Self {
        Self { record }
    }

    pub fn from_parts(
        path: impl Into<String>,
        title: Option<String>,
        artist: Option<String>,
        album: Option<String>,
        bpm: Option<f64>,
        musical_key: Option<String>,
        duration_secs: f64,
        format: impl Into<String>,
        sample_rate: i64,
        bits_per_sample: i64,
        codec: impl Into<String>,
    ) -> Self {
        let path = path.into();
        let format = format.into();
        let codec = codec.into();
        Self::from_record(TrackRecord {
            identity: path.clone(),
            path: path.clone(),
            format,
            room: Room::Inbox,
            processed: false,
            keeper: true,
            playable: true,
            unplayable_reason: None,
            title: nonempty(title),
            artist: nonempty(artist),
            album_artist: None,
            album: nonempty(album),
            date: None,
            track_number: None,
            genres: None,
            remixer: None,
            label: None,
            has_cover: false,
            bpm,
            musical_key: musical_key.and_then(|value| camelot_of(Some(&value))),
            bpm_user_edited: false,
            key_user_edited: false,
            receipt: None,
            source: None,
            duration_secs,
            sample_rate: sample_rate.max(0) as u32,
            channels: 2,
            bits_per_sample: bits_per_sample.max(0) as u32,
            codec,
            fingerprint: Vec::new(),
            pcm_sha256: None,
            fields: Default::default(),
            mtime_ms: 0.0,
            size: 0,
        })
    }

    pub fn with_room(mut self, room: Room) -> Self {
        self.record.room = room;
        self.record.processed = room != Room::Inbox;
        self
    }

    pub fn path(&self) -> &str {
        &self.record.path
    }

    pub fn title(&self) -> String {
        track_title(&self.record)
    }

    pub fn artist(&self) -> String {
        track_artist_line(&self.record)
    }

    pub fn album(&self) -> String {
        self.record.album.clone().unwrap_or_default()
    }

    pub fn bpm_label(&self) -> String {
        let label = format_bpm(self.record.bpm);
        if label.is_empty() {
            "—".into()
        } else {
            label
        }
    }

    pub fn key_label(&self, notation: KeyNotation) -> String {
        let label = format_key(self.record.musical_key.as_deref(), notation);
        if label.is_empty() {
            "—".into()
        } else {
            label
        }
    }

    pub fn time_label(&self) -> String {
        format_duration(self.record.duration_secs)
    }

    pub fn quality_label(&self) -> String {
        format_quality(
            i64::from(self.record.bits_per_sample),
            i64::from(self.record.sample_rate),
            &self.record.format,
        )
    }

    pub fn cell(&self, key: &str, notation: KeyNotation) -> String {
        match key {
            "title" => self.title(),
            "artist" => empty_dash(&self.artist()),
            "album" => empty_dash(&self.album()),
            "bpm" => self.bpm_label(),
            "key" => self.key_label(notation),
            "time" => self.time_label(),
            "quality" => empty_dash(&self.quality_label()),
            _ => String::new(),
        }
    }

    pub fn initial(&self) -> String {
        self.title()
            .chars()
            .next()
            .map(|ch| ch.to_uppercase().to_string())
            .unwrap_or_else(|| "·".into())
    }
}

pub fn track_title(record: &TrackRecord) -> String {
    record
        .title
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| file_stem(&record.path))
}

pub fn track_artist_line(record: &TrackRecord) -> String {
    record
        .artist
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("")
        .to_string()
}

pub fn format_source(source: Option<&str>) -> String {
    match source.map(str::trim).filter(|value| !value.is_empty()) {
        Some("ytdlp") => "yt-dlp".into(),
        Some("manual") => "manual".into(),
        Some("unknown") | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn nonempty(value: Option<String>) -> Option<String> {
    value.and_then(|value| {
        let trimmed = value.trim().to_string();
        (!trimmed.is_empty()).then_some(trimmed)
    })
}

fn empty_dash(value: &str) -> String {
    if value.trim().is_empty() {
        "—".into()
    } else {
        value.to_string()
    }
}

fn file_stem(path: &str) -> String {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Untitled")
        .to_string()
}

/// Same clock as `packages/domain/src/track-display.ts` `formatDuration`.
pub fn format_duration(secs: f64) -> String {
    if !secs.is_finite() || secs <= 0.0 {
        return "—".into();
    }
    let total = secs.round() as i64;
    let minutes = total / 60;
    let seconds = total % 60;
    format!("{minutes}:{seconds:02}")
}

/// Same badge as `formatQualityBadge` — `24-bit 44.1kHz`, else format.
pub fn format_quality(bits_per_sample: i64, sample_rate: i64, format: &str) -> String {
    let bits = if bits_per_sample > 0 {
        Some(format!("{bits_per_sample}-bit"))
    } else {
        None
    };
    let rate = format_sample_rate_compact(sample_rate);
    match (bits, rate) {
        (Some(bits), Some(rate)) => format!("{bits} {rate}"),
        (None, Some(rate)) => rate,
        _ => {
            let format = format.trim();
            if format.is_empty() {
                String::new()
            } else {
                format.to_uppercase()
            }
        }
    }
}

fn format_sample_rate_compact(hz: i64) -> Option<String> {
    if hz <= 0 {
        return None;
    }
    let khz = hz as f64 / 1000.0;
    let labeled = if (khz - khz.round()).abs() < f64::EPSILON {
        format!("{} kHz", khz as i64)
    } else {
        format!("{khz:.1} kHz")
    };
    Some(labeled.replace(' ', ""))
}

/// Canonical Camelot label via `muse-domain`. Unknown input is empty.
pub fn to_camelot(raw: &str) -> String {
    format_key(Some(raw), KeyNotation::Camelot)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duration_matches_domain() {
        assert_eq!(format_duration(0.0), "—");
        assert_eq!(format_duration(125.4), "2:05");
        assert_eq!(format_duration(59.4), "0:59");
    }

    #[test]
    fn quality_matches_domain() {
        assert_eq!(format_quality(24, 44100, "flac"), "24-bit 44.1kHz");
        assert_eq!(format_quality(0, 48000, "wav"), "48kHz");
        assert_eq!(format_quality(0, 0, "flac"), "FLAC");
    }

    #[test]
    fn camelot_from_musical_and_passthrough() {
        assert_eq!(to_camelot("8A"), "8A");
        assert_eq!(to_camelot("am"), "8A");
        assert_eq!(to_camelot("C#m"), "12A");
        assert_eq!(to_camelot("F#"), "2B");
        assert_eq!(to_camelot("unknown"), "");
    }
}
