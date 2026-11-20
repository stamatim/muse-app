//! Row / palette track actions. Port of `apps/desktop/src/track-actions.ts`.

use muse_domain::{Room, TrackRecord};

use crate::actions::*;
use gpui_kit::Action;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TrackActionId {
    Play,
    PlayNext,
    AddQueue,
    Reveal,
    CopyPath,
    Identify,
    Process,
    DjOn,
    DjOff,
    Cold,
    Trash,
}

impl TrackActionId {
    pub fn boxed_action(self) -> Box<dyn Action> {
        match self {
            Self::Play => Box::new(TrackPlay),
            Self::PlayNext => Box::new(TrackPlayNext),
            Self::AddQueue => Box::new(TrackAddQueue),
            Self::Reveal => Box::new(TrackReveal),
            Self::CopyPath => Box::new(TrackCopyPath),
            Self::Identify => Box::new(TrackIdentify),
            Self::Process => Box::new(TrackProcess),
            Self::DjOn => Box::new(TrackDjOn),
            Self::DjOff => Box::new(TrackDjOff),
            Self::Cold => Box::new(TrackCold),
            Self::Trash => Box::new(TrackTrash),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Play => "Play",
            Self::PlayNext => "Play next",
            Self::AddQueue => "Add to queue",
            Self::Reveal => "Reveal in Finder",
            Self::CopyPath => "Copy path",
            Self::Identify => "Identify",
            Self::Process => "Mark processed",
            Self::DjOn => "Add to DJ library",
            Self::DjOff => "Remove from DJ library",
            Self::Cold => "Move to cold storage",
            Self::Trash => "Move to Trash…",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TrackAction {
    pub id: TrackActionId,
    pub enabled: bool,
}

impl TrackAction {
    pub fn label(self) -> &'static str {
        self.id.label()
    }
}

pub fn actions_for_tracks(tracks: &[TrackRecord]) -> Vec<TrackAction> {
    if tracks.is_empty() {
        return Vec::new();
    }
    let one = tracks.len() == 1;
    let first = &tracks[0];
    vec![
        TrackAction {
            id: TrackActionId::Play,
            enabled: one && first.playable,
        },
        TrackAction {
            id: TrackActionId::PlayNext,
            enabled: tracks.iter().any(|track| track.playable),
        },
        TrackAction {
            id: TrackActionId::AddQueue,
            enabled: tracks.iter().any(|track| track.playable),
        },
        TrackAction {
            id: TrackActionId::Reveal,
            enabled: one,
        },
        TrackAction {
            id: TrackActionId::CopyPath,
            enabled: one,
        },
        TrackAction {
            id: TrackActionId::Identify,
            enabled: true,
        },
        TrackAction {
            id: TrackActionId::Process,
            enabled: tracks
                .iter()
                .any(|track| track.playable && !track.processed && track.room == Room::Inbox),
        },
        TrackAction {
            id: TrackActionId::DjOn,
            enabled: tracks
                .iter()
                .any(|track| track.processed && track.room != Room::Dj),
        },
        TrackAction {
            id: TrackActionId::DjOff,
            enabled: tracks.iter().any(|track| track.room == Room::Dj),
        },
        TrackAction {
            id: TrackActionId::Cold,
            enabled: tracks.iter().any(|track| track.room != Room::Cold),
        },
        TrackAction {
            id: TrackActionId::Trash,
            enabled: true,
        },
    ]
}

pub fn recover_status(message: &str) -> String {
    let text = message.trim();
    if text.is_empty() {
        return "Something failed. Try again.".into();
    }
    if regex_has_recovery(text) {
        text.into()
    } else {
        format!("{text} Try again, or Rebuild if the list looks stale.")
    }
}

fn regex_has_recovery(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("try again")
        || lower.contains("check ")
        || lower.contains("type ")
        || lower.contains("choose ")
        || lower.contains("open ")
        || lower.contains("rebuild")
        || lower.contains("identify")
}

pub fn ingest_url_looks_valid(url: &str) -> bool {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        && trimmed.split_whitespace().count() == 1
        && trimmed.len() > 8
}

pub fn ingest_url_hint() -> &'static str {
    "Paste a full http(s) URL. yt-dlp needs the whole link."
}

pub fn bulk_trash_title(count: usize, name: Option<&str>) -> String {
    if count == 1 {
        match name {
            Some(name) if !name.is_empty() => format!("Move “{name}” to Trash?"),
            _ => "Move this file to Trash?".into(),
        }
    } else {
        format!("Move {count} files to Trash?")
    }
}

pub fn bulk_trash_detail(count: usize) -> &'static str {
    if count == 1 {
        "It leaves the library and is not cold-stored. You can restore it from the Trash. Muse will not permanently delete it."
    } else {
        "They leave the library and are not cold-stored. You can restore them from the Trash. Muse will not permanently delete them."
    }
}

/// `verb` is the past participle phrase ("Processed", "Moved to cold storage").
pub fn summarize_bulk(verb: &str, ok: usize, fail: usize) -> String {
    let done = if verb.is_empty() {
        String::new()
    } else {
        let mut chars = verb.chars();
        match chars.next() {
            Some(first) => first.to_lowercase().collect::<String>() + chars.as_str(),
            None => String::new(),
        }
    };
    let tracks = |count: usize| {
        if count == 1 {
            "1 track".to_string()
        } else {
            format!("{count} tracks")
        }
    };
    if ok == 0 && fail == 0 {
        "Nothing to change".into()
    } else if fail == 0 {
        format!("{} {done}", tracks(ok))
    } else if ok == 0 {
        format!("{} failed. Try again.", tracks(fail))
    } else {
        format!("{} {done}, {fail} failed", tracks(ok))
    }
}

pub fn bulk_failure_detail(title: Option<&str>, path: &str, cause: &str) -> String {
    let name = title
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            std::path::Path::new(path)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or(path)
                .to_string()
        });
    format!("{name}: {}", recover_status(cause))
}

pub fn file_stem_name(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(path)
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use muse_domain::TrackRecord;

    fn record(room: Room, playable: bool, processed: bool) -> TrackRecord {
        TrackRecord {
            identity: "x".into(),
            path: "/x.wav".into(),
            format: "wav".into(),
            room,
            processed,
            keeper: processed,
            playable,
            unplayable_reason: None,
            title: Some("X".into()),
            artist: None,
            album_artist: None,
            album: None,
            date: None,
            track_number: None,
            genres: None,
            remixer: None,
            label: None,
            has_cover: false,
            bpm: None,
            musical_key: None,
            bpm_user_edited: false,
            key_user_edited: false,
            receipt: None,
            source: None,
            duration_secs: 1.0,
            sample_rate: 44100,
            channels: 2,
            bits_per_sample: 16,
            codec: "pcm".into(),
            fingerprint: Vec::new(),
            pcm_sha256: None,
            fields: Default::default(),
            mtime_ms: 0.0,
            size: 0,
        }
    }

    #[test]
    fn summarize_bulk_matches_gpuix() {
        assert_eq!(summarize_bulk("Processed", 3, 0), "3 tracks processed");
        assert_eq!(
            summarize_bulk("Moved to cold storage", 1, 0),
            "1 track moved to cold storage"
        );
        assert_eq!(
            summarize_bulk("Processed", 2, 1),
            "2 tracks processed, 1 failed"
        );
        assert_eq!(
            summarize_bulk("Processed", 0, 2),
            "2 tracks failed. Try again."
        );
        assert_eq!(summarize_bulk("Identified", 0, 0), "Nothing to change");
    }

    #[test]
    fn ingest_url_needs_a_full_http_link() {
        assert!(ingest_url_looks_valid("https://soundcloud.com/x"));
        assert!(ingest_url_looks_valid("  http://example.com/a  "));
        assert!(!ingest_url_looks_valid("soundcloud.com/x"));
        assert!(!ingest_url_looks_valid(""));
    }

    #[test]
    fn play_requires_one_playable_track() {
        let inbox = record(Room::Inbox, true, false);
        let actions = actions_for_tracks(&[inbox.clone()]);
        assert!(
            actions
                .iter()
                .find(|a| a.id == TrackActionId::Play)
                .unwrap()
                .enabled
        );
        assert!(
            actions
                .iter()
                .find(|a| a.id == TrackActionId::Process)
                .unwrap()
                .enabled
        );
        let two = actions_for_tracks(&[inbox.clone(), inbox]);
        assert!(
            !two.iter()
                .find(|a| a.id == TrackActionId::Play)
                .unwrap()
                .enabled
        );
        assert!(
            !two.iter()
                .find(|a| a.id == TrackActionId::Reveal)
                .unwrap()
                .enabled
        );
    }

    #[test]
    fn dj_and_cold_follow_room() {
        let dj = record(Room::Dj, true, true);
        let actions = actions_for_tracks(&[dj]);
        assert!(
            actions
                .iter()
                .find(|a| a.id == TrackActionId::DjOff)
                .unwrap()
                .enabled
        );
        assert!(
            !actions
                .iter()
                .find(|a| a.id == TrackActionId::DjOn)
                .unwrap()
                .enabled
        );
        assert!(
            actions
                .iter()
                .find(|a| a.id == TrackActionId::Cold)
                .unwrap()
                .enabled
        );
    }
}
