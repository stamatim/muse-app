//! Track row model and the same display rules the gpuix library uses.

use std::cmp::Ordering;
use std::path::Path;

/// One library row, already flattened for the table.
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub bpm: Option<f64>,
    pub musical_key: Option<String>,
    pub duration_secs: f64,
    pub format: String,
    pub sample_rate: i64,
    pub bits_per_sample: i64,
    pub codec: String,
}

impl Track {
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
        let title = title
            .and_then(|value| {
                let trimmed = value.trim().to_string();
                (!trimmed.is_empty()).then_some(trimmed)
            })
            .unwrap_or_else(|| file_stem(&path));
        Self {
            path,
            title,
            artist: artist.unwrap_or_default(),
            album: album.unwrap_or_default(),
            bpm,
            musical_key,
            duration_secs,
            format: format.into(),
            sample_rate,
            bits_per_sample,
            codec: codec.into(),
        }
    }

    pub fn bpm_label(&self) -> String {
        match self.bpm {
            Some(bpm) if bpm > 0.0 && bpm.is_finite() => {
                if (bpm - bpm.round()).abs() < 0.05 {
                    format!("{}", bpm.round() as i64)
                } else {
                    format!("{bpm:.1}")
                }
            }
            _ => "—".into(),
        }
    }

    pub fn key_label(&self) -> String {
        self.musical_key
            .as_deref()
            .map(to_camelot)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "—".into())
    }

    pub fn time_label(&self) -> String {
        format_duration(self.duration_secs)
    }

    pub fn quality_label(&self) -> String {
        format_quality(self.bits_per_sample, self.sample_rate, &self.format)
    }

    pub fn cell(&self, key: &str) -> String {
        match key {
            "title" => self.title.clone(),
            "artist" => empty_dash(&self.artist),
            "album" => empty_dash(&self.album),
            "bpm" => self.bpm_label(),
            "key" => self.key_label(),
            "time" => self.time_label(),
            "quality" => empty_dash(&self.quality_label()),
            _ => String::new(),
        }
    }

    pub fn cmp_by(&self, other: &Self, key: &str) -> Ordering {
        match key {
            "title" => cmp_text(&self.title, &other.title),
            "artist" => cmp_text(&self.artist, &other.artist),
            "album" => cmp_text(&self.album, &other.album),
            "bpm" => cmp_opt_f64(self.bpm, other.bpm),
            "key" => cmp_text(&self.key_label(), &other.key_label()),
            "time" => self
                .duration_secs
                .partial_cmp(&other.duration_secs)
                .unwrap_or(Ordering::Equal),
            "quality" => cmp_text(&self.quality_label(), &other.quality_label()),
            _ => Ordering::Equal,
        }
        .then_with(|| cmp_text(&self.title, &other.title))
        .then_with(|| self.path.cmp(&other.path))
    }
}

fn empty_dash(value: &str) -> String {
    if value.trim().is_empty() {
        "—".into()
    } else {
        value.to_string()
    }
}

fn cmp_text(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}

fn cmp_opt_f64(a: Option<f64>, b: Option<f64>) -> Ordering {
    match (a, b) {
        (Some(a), Some(b)) => a.partial_cmp(&b).unwrap_or(Ordering::Equal),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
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

/// Open-key / Camelot label. Values already in `8A` form pass through.
pub fn to_camelot(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if is_camelot(trimmed) {
        return trimmed.to_uppercase();
    }
    let compact = trimmed
        .replace([' ', '-'], "")
        .replace("major", "")
        .replace("minor", "m")
        .replace("min", "m");
    let (letter, minor) = if let Some(letter) = compact.strip_suffix('m') {
        (letter, true)
    } else if compact.ends_with('A') && compact.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return compact.to_uppercase();
    } else {
        (compact.as_str(), false)
    };
    let letter = letter.replace("♯", "#").replace("♭", "b");
    match camelot_pair(&letter.to_ascii_lowercase(), minor) {
        Some(label) => label.into(),
        None => trimmed.to_string(),
    }
}

fn is_camelot(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 2 || bytes.len() > 3 {
        return false;
    }
    let (num, mode) = bytes.split_at(bytes.len() - 1);
    let ok_num = num.iter().all(|b| b.is_ascii_digit())
        && matches!(std::str::from_utf8(num).ok().and_then(|n| n.parse::<u8>().ok()), Some(1..=12));
    ok_num && matches!(mode[0], b'A' | b'a' | b'B' | b'b')
}

fn camelot_pair(letter: &str, minor: bool) -> Option<&'static str> {
    // Standard Camelot wheel. Enharmonic spellings share a slot.
    let major_keys = [
        ("c", "8B"),
        ("g", "9B"),
        ("d", "10B"),
        ("a", "11B"),
        ("e", "12B"),
        ("b", "1B"),
        ("f#", "2B"),
        ("gb", "2B"),
        ("c#", "3B"),
        ("db", "3B"),
        ("g#", "4B"),
        ("ab", "4B"),
        ("d#", "5B"),
        ("eb", "5B"),
        ("a#", "6B"),
        ("bb", "6B"),
        ("f", "7B"),
    ];
    let minor_keys = [
        ("a", "8A"),
        ("e", "9A"),
        ("b", "10A"),
        ("f#", "11A"),
        ("gb", "11A"),
        ("c#", "12A"),
        ("db", "12A"),
        ("g#", "1A"),
        ("ab", "1A"),
        ("d#", "2A"),
        ("eb", "2A"),
        ("a#", "3A"),
        ("bb", "3A"),
        ("f", "4A"),
        ("c", "5A"),
        ("g", "6A"),
        ("d", "7A"),
    ];
    let table = if minor { &minor_keys } else { &major_keys };
    table.iter().find(|(key, _)| *key == letter).map(|(_, slot)| *slot)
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
        assert_eq!(to_camelot("unknown"), "unknown");
    }
}
