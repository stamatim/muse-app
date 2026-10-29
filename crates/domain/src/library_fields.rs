use crate::bpm::{format_bpm, parse_bpm_str};
use crate::musical_key::{camelot_of, parse_key};
use crate::types::{AudioTags, TrackRecord};

#[derive(Debug, Clone, PartialEq)]
pub struct LibraryFields {
    pub bpm: Option<f64>,
    pub musical_key: Option<String>,
    pub bpm_user_edited: bool,
    pub key_user_edited: bool,
}

impl LibraryFields {
    pub fn empty() -> Self {
        Self {
            bpm: None,
            musical_key: None,
            bpm_user_edited: false,
            key_user_edited: false,
        }
    }
}

impl From<&TrackRecord> for LibraryFields {
    fn from(track: &TrackRecord) -> Self {
        Self {
            bpm: track.bpm,
            musical_key: track.musical_key.clone(),
            bpm_user_edited: track.bpm_user_edited,
            key_user_edited: track.key_user_edited,
        }
    }
}

/// Keep a user edit; otherwise take the freshly read tag.
pub fn merge_library_fields(existing: Option<&LibraryFields>, tags: &AudioTags) -> LibraryFields {
    LibraryFields {
        bpm: if existing.is_some_and(|item| item.bpm_user_edited) {
            existing.and_then(|item| item.bpm)
        } else {
            parse_bpm_str(tags.bpm.as_deref().unwrap_or(""))
        },
        musical_key: if existing.is_some_and(|item| item.key_user_edited) {
            existing.and_then(|item| item.musical_key.clone())
        } else {
            camelot_of(tags.key.as_deref())
        },
        bpm_user_edited: existing.is_some_and(|item| item.bpm_user_edited),
        key_user_edited: existing.is_some_and(|item| item.key_user_edited),
    }
}

#[derive(Debug, Clone, Default)]
pub struct LibraryFieldDraft {
    pub bpm: Option<Option<String>>,
    pub key: Option<Option<String>>,
}

/// Apply inspector edits. Invalid text leaves that field unchanged so a typo
/// does not wipe a good value. Empty text clears the field and still counts as an edit.
pub fn apply_library_field_edits(track: &TrackRecord, input: &LibraryFieldDraft) -> TrackRecord {
    let mut next = track.clone();
    if let Some(bpm) = &input.bpm {
        let trimmed = bpm.as_deref().unwrap_or("").trim();
        if trimmed.is_empty() {
            next.bpm = None;
            next.bpm_user_edited = true;
        } else if let Some(parsed) = parse_bpm_str(trimmed) {
            next.bpm = Some(parsed);
            next.bpm_user_edited = true;
        }
    }
    if let Some(key) = &input.key {
        let trimmed = key.as_deref().unwrap_or("").trim();
        if trimmed.is_empty() {
            next.musical_key = None;
            next.key_user_edited = true;
        } else if let Some(parsed) = parse_key(Some(trimmed)) {
            next.musical_key = Some(parsed.camelot);
            next.key_user_edited = true;
        }
    }
    next
}

pub fn library_draft_from_track(track: &TrackRecord) -> (String, String) {
    (
        format_bpm(track.bpm),
        track.musical_key.clone().unwrap_or_default(),
    )
}

/// After a rebuild into a staging cache, copy user BPM/key edits from the live index.
pub fn preserve_user_library_edits(
    next: TrackRecord,
    previous: Option<&LibraryFields>,
) -> TrackRecord {
    let Some(previous) = previous else {
        return next;
    };
    TrackRecord {
        bpm: if previous.bpm_user_edited {
            previous.bpm
        } else {
            next.bpm
        },
        musical_key: if previous.key_user_edited {
            previous.musical_key.clone()
        } else {
            next.musical_key
        },
        bpm_user_edited: previous.bpm_user_edited,
        key_user_edited: previous.key_user_edited,
        ..next
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Room;
    use std::collections::BTreeMap;

    fn track() -> TrackRecord {
        TrackRecord {
            identity: "/a.wav".into(),
            path: "/a.wav".into(),
            format: "wav".into(),
            room: Room::Inbox,
            processed: false,
            keeper: true,
            playable: true,
            unplayable_reason: None,
            title: None,
            artist: None,
            album_artist: None,
            album: None,
            date: None,
            track_number: None,
            genres: None,
            remixer: None,
            label: None,
            has_cover: false,
            bpm: Some(120.0),
            musical_key: Some("8A".into()),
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
            fields: BTreeMap::new(),
            mtime_ms: 1.0,
            size: 1,
        }
    }

    #[test]
    fn tag_values_win_until_the_user_edits() {
        let from_tags = merge_library_fields(
            None,
            &AudioTags {
                bpm: Some("128".into()),
                key: Some("Am".into()),
                ..AudioTags::default()
            },
        );
        assert_eq!(from_tags.bpm, Some(128.0));
        assert_eq!(from_tags.musical_key.as_deref(), Some("8A"));
        assert!(!from_tags.bpm_user_edited);

        let kept = merge_library_fields(
            Some(&LibraryFields {
                bpm: Some(99.0),
                musical_key: Some("5A".into()),
                bpm_user_edited: true,
                key_user_edited: true,
            }),
            &AudioTags {
                bpm: Some("140".into()),
                key: Some("C".into()),
                ..AudioTags::default()
            },
        );
        assert_eq!(kept.bpm, Some(99.0));
        assert_eq!(kept.musical_key.as_deref(), Some("5A"));
    }

    #[test]
    fn inspector_edits_stay_on_the_record() {
        let edited = apply_library_field_edits(
            &track(),
            &LibraryFieldDraft {
                bpm: Some(Some("128.5".into())),
                key: Some(Some("1m".into())),
            },
        );
        assert_eq!(edited.bpm, Some(128.5));
        assert_eq!(edited.musical_key.as_deref(), Some("8A"));
        assert!(edited.bpm_user_edited);
        assert!(edited.key_user_edited);
    }

    #[test]
    fn empty_inspector_text_clears_and_counts_as_edit() {
        let cleared = apply_library_field_edits(
            &track(),
            &LibraryFieldDraft {
                bpm: Some(Some("  ".into())),
                key: Some(Some(String::new())),
            },
        );
        assert_eq!(cleared.bpm, None);
        assert_eq!(cleared.musical_key, None);
        assert!(cleared.bpm_user_edited);
        assert!(cleared.key_user_edited);
    }

    #[test]
    fn invalid_inspector_text_leaves_the_value() {
        let same = apply_library_field_edits(
            &track(),
            &LibraryFieldDraft {
                bpm: Some(Some("fast".into())),
                key: Some(Some("banana".into())),
            },
        );
        assert_eq!(same.bpm, Some(120.0));
        assert_eq!(same.musical_key.as_deref(), Some("8A"));
        assert!(!same.bpm_user_edited);
        assert!(!same.key_user_edited);
    }
}
