use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::musical_key::KeyNotation;

pub const AUDIO_EXTENSIONS: &[&str] = &[
    "wav", "aiff", "aif", "flac", "mp3", "m4a", "mp4", "aac", "ogg", "opus", "wv", "aifc",
];

pub const DEFAULT_FILENAME_PATTERN: &str = "{artist} - {title}";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Room {
    Inbox,
    Collection,
    Dj,
    Cold,
}

impl Room {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Inbox => "inbox",
            Self::Collection => "collection",
            Self::Dj => "dj",
            Self::Cold => "cold",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "inbox" => Some(Self::Inbox),
            "collection" => Some(Self::Collection),
            "dj" => Some(Self::Dj),
            "cold" => Some(Self::Cold),
            _ => None,
        }
    }
}

impl std::fmt::Display for Room {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackSort {
    Artist,
    Title,
    Album,
    Duration,
    Bpm,
    Key,
    Format,
    SampleRate,
    Source,
    Path,
}

impl TrackSort {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "artist" => Some(Self::Artist),
            "title" => Some(Self::Title),
            "album" => Some(Self::Album),
            "duration" => Some(Self::Duration),
            "bpm" => Some(Self::Bpm),
            "key" => Some(Self::Key),
            "format" => Some(Self::Format),
            "sampleRate" => Some(Self::SampleRate),
            "source" => Some(Self::Source),
            "path" => Some(Self::Path),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Artist => "artist",
            Self::Title => "title",
            Self::Album => "album",
            Self::Duration => "duration",
            Self::Bpm => "bpm",
            Self::Key => "key",
            Self::Format => "format",
            Self::SampleRate => "sampleRate",
            Self::Source => "source",
            Self::Path => "path",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SortDir {
    #[default]
    Asc,
    Desc,
}

impl SortDir {
    pub fn parse(value: &str) -> Self {
        if value == "desc" {
            Self::Desc
        } else {
            Self::Asc
        }
    }

    pub fn as_sql(self) -> &'static str {
        match self {
            Self::Asc => "ASC",
            Self::Desc => "DESC",
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct TrackQuery {
    pub search: Option<String>,
    pub sort_by: Option<TrackSort>,
    pub sort_dir: SortDir,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AudioTags {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub date: Option<String>,
    pub track_number: Option<String>,
    pub genres: Option<String>,
    pub remixer: Option<String>,
    pub label: Option<String>,
    /// Raw TBPM / Vorbis BPM / MP4 tmpo text. Not written back.
    pub bpm: Option<String>,
    /// Raw TKEY / INITIALKEY / key atom text. Not written back.
    pub key: Option<String>,
    pub has_cover: bool,
}

impl From<&muse_identity::AudioTags> for AudioTags {
    fn from(tags: &muse_identity::AudioTags) -> Self {
        Self {
            title: tags.title.clone(),
            artist: tags.artist.clone(),
            album_artist: tags.album_artist.clone(),
            album: tags.album.clone(),
            date: tags.date.clone(),
            track_number: tags.track_number.clone(),
            genres: tags.genres.clone(),
            remixer: tags.remixer.clone(),
            label: tags.label.clone(),
            bpm: tags.bpm.clone(),
            key: tags.key.clone(),
            has_cover: tags.has_cover,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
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

impl AudioTags {
    /// Tags written back to the file. BPM and key stay SQLite-only.
    pub fn for_write_back(&self) -> muse_identity::AudioTags {
        muse_identity::AudioTags {
            title: self.title.clone(),
            artist: self.artist.clone(),
            album_artist: self.album_artist.clone(),
            album: self.album.clone(),
            date: self.date.clone(),
            track_number: self.track_number.clone(),
            genres: self.genres.clone(),
            remixer: self.remixer.clone(),
            label: self.label.clone(),
            bpm: None,
            key: None,
            has_cover: self.has_cover,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ProbeSnapshot {
    pub path: String,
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

impl ProbeSnapshot {
    pub fn from_probe(path: impl Into<String>, probe: &ProbeResult) -> Self {
        Self {
            path: path.into(),
            playable: probe.playable,
            unplayable_reason: probe.unplayable_reason.clone(),
            pcm_sha256: probe.pcm_sha256.clone(),
            fingerprint: probe.fingerprint.clone(),
            identity_hint: probe.identity_hint.clone(),
            format: probe.format.clone(),
            codec: probe.codec.clone(),
            sample_rate: probe.sample_rate,
            channels: probe.channels,
            bits_per_sample: probe.bits_per_sample,
            duration_secs: probe.duration_secs,
            tags: probe.tags.clone(),
        }
    }

    pub fn from_track(track: &TrackRecord) -> Self {
        Self {
            path: track.path.clone(),
            playable: track.playable,
            unplayable_reason: track.unplayable_reason.clone(),
            pcm_sha256: track.pcm_sha256.clone(),
            fingerprint: track.fingerprint.clone(),
            identity_hint: track.identity.clone(),
            format: track.format.clone(),
            codec: track.codec.clone(),
            sample_rate: track.sample_rate,
            channels: track.channels,
            bits_per_sample: track.bits_per_sample,
            duration_secs: track.duration_secs,
            tags: AudioTags {
                title: track.title.clone(),
                artist: track.artist.clone(),
                album_artist: track.album_artist.clone(),
                album: track.album.clone(),
                date: track.date.clone(),
                track_number: track.track_number.clone(),
                genres: track.genres.clone(),
                remixer: track.remixer.clone(),
                label: track.label.clone(),
                bpm: track.bpm.map(|value| value.to_string()),
                key: track.musical_key.clone(),
                has_cover: track.has_cover,
            },
        }
    }

    pub fn as_probe(&self) -> ProbeResult {
        ProbeResult {
            playable: self.playable,
            unplayable_reason: self.unplayable_reason.clone(),
            pcm_sha256: self.pcm_sha256.clone(),
            fingerprint: self.fingerprint.clone(),
            identity_hint: self.identity_hint.clone(),
            format: self.format.clone(),
            codec: self.codec.clone(),
            sample_rate: self.sample_rate,
            channels: self.channels,
            bits_per_sample: self.bits_per_sample,
            duration_secs: self.duration_secs,
            tags: self.tags.clone(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct MetadataInput {
    pub tags: AudioTags,
    pub fields: BTreeMap<String, String>,
    pub cover: Option<CoverInput>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoverInput {
    pub mime: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NearMissMatch {
    pub path: String,
    pub candidate: String,
    pub similarity: f64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct IdentityReport {
    pub identified: Vec<String>,
    pub unplayable: Vec<String>,
    pub rejected_same_format: Vec<String>,
    pub demoted_to_cold: Vec<String>,
    pub near_misses: Vec<NearMissMatch>,
    pub notes: Vec<String>,
}

impl From<muse_identity::ProbeResult> for ProbeResult {
    fn from(probe: muse_identity::ProbeResult) -> Self {
        Self {
            playable: probe.playable,
            unplayable_reason: probe.unplayable_reason,
            pcm_sha256: probe.pcm_sha256,
            fingerprint: probe.fingerprint,
            identity_hint: probe.identity_hint,
            format: probe.format,
            codec: probe.codec,
            sample_rate: probe.sample_rate,
            channels: probe.channels,
            bits_per_sample: probe.bits_per_sample,
            duration_secs: probe.duration_secs,
            tags: AudioTags::from(&probe.tags),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SchemaFieldKind {
    String,
    Number,
    Boolean,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SchemaField {
    pub key: String,
    pub label: String,
    pub kind: SchemaFieldKind,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MuseSchema {
    #[serde(default)]
    pub fields: Vec<SchemaField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AcquiredKind {
    Ytdlp,
    Manual,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Acquired {
    pub kind: AcquiredKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub receipt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkRecord {
    pub identity: String,
    #[serde(default)]
    pub fingerprint: Vec<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pcm_sha256: Option<String>,
    #[serde(default)]
    pub processed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acquired: Option<Acquired>,
    #[serde(default)]
    pub fields: BTreeMap<String, String>,
}

impl WorkRecord {
    pub fn empty(identity: impl Into<String>) -> Self {
        Self {
            identity: identity.into(),
            fingerprint: Vec::new(),
            pcm_sha256: None,
            processed: false,
            acquired: None,
            fields: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrackRecord {
    pub identity: String,
    pub path: String,
    pub format: String,
    pub room: Room,
    pub processed: bool,
    pub keeper: bool,
    pub playable: bool,
    pub unplayable_reason: Option<String>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub date: Option<String>,
    pub track_number: Option<String>,
    pub genres: Option<String>,
    pub remixer: Option<String>,
    pub label: Option<String>,
    pub has_cover: bool,
    pub bpm: Option<f64>,
    pub musical_key: Option<String>,
    pub bpm_user_edited: bool,
    pub key_user_edited: bool,
    pub receipt: Option<String>,
    pub source: Option<String>,
    pub duration_secs: f64,
    pub sample_rate: u32,
    pub channels: u32,
    pub bits_per_sample: u32,
    pub codec: String,
    pub fingerprint: Vec<u32>,
    pub pcm_sha256: Option<String>,
    pub fields: BTreeMap<String, String>,
    pub mtime_ms: f64,
    pub size: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayQueue {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ahead: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub queued: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shuffle: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<f64>,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collection_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inbox_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cold_storage_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dj_library_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filename_pattern: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inspector_open: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sidebar_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inspector_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playback_speed: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub muted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_notation: Option<KeyNotation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub queue: Option<PlayQueue>,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            vault_path: None,
            collection_path: None,
            inbox_path: None,
            cold_storage_path: None,
            dj_library_path: None,
            filename_pattern: Some(DEFAULT_FILENAME_PATTERN.into()),
            inspector_open: None,
            sidebar_width: None,
            inspector_width: None,
            playback_speed: None,
            volume: None,
            muted: None,
            key_notation: None,
            queue: None,
            extra: serde_json::Map::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedSettings {
    pub vault_path: PathBuf,
    pub inbox_path: PathBuf,
    pub collection_path: PathBuf,
    pub cold_storage_path: PathBuf,
    pub duplicates_path: PathBuf,
    pub dj_library_path: Option<PathBuf>,
    pub filename_pattern: String,
    pub muse_dir: PathBuf,
    pub works_dir: PathBuf,
    pub schema_path: PathBuf,
    pub cache_path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexSyncMode {
    Incremental,
    Rebuild,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexSyncReport {
    pub mode: IndexSyncMode,
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub unchanged: usize,
    pub probed: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexProgress {
    pub done: usize,
    pub total: usize,
    pub path: Option<String>,
}
