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

pub fn kit_missing(feature: &str) -> String {
    format!("{feature} isn’t in muse-kit yet. Use gpuix for this write path.")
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
    #[test]
    fn kit_missing_copy_names_gpuix() {
        assert!(kit_missing("Identify").contains("gpuix"));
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
