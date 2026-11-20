use crate::keeper::{explain_keeper, keeper_score};
use crate::types::ProbeSnapshot;

pub const SAME_WORK_THRESHOLD: f64 = muse_identity::SAME_WORK_THRESHOLD;
pub const NEAR_MISS_THRESHOLD: f64 = 0.7;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorkComparison {
    pub same: bool,
    pub similarity: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchClass {
    Same,
    NearMiss,
    Different,
}

#[derive(Debug, Clone, PartialEq)]
pub enum IdentityDecision {
    Accept,
    Unplayable,
    RejectSameFormat {
        keep_path: String,
        drop_path: String,
        reason: String,
        keep_score: f64,
        drop_score: f64,
    },
    DemoteLoser {
        keeper_path: String,
        loser_path: String,
        reason: String,
        keep_score: f64,
        drop_score: f64,
    },
}

pub fn classify_comparison(comparison: WorkComparison) -> MatchClass {
    if comparison.same || comparison.similarity >= SAME_WORK_THRESHOLD {
        MatchClass::Same
    } else if comparison.similarity >= NEAR_MISS_THRESHOLD {
        MatchClass::NearMiss
    } else {
        MatchClass::Different
    }
}

pub fn compare_probes(
    left: &crate::types::ProbeResult,
    right: &crate::types::ProbeResult,
) -> WorkComparison {
    let similarity = muse_identity::similarity(&left.fingerprint, &right.fingerprint);
    WorkComparison {
        same: crate::library::same_work(left, right),
        similarity,
    }
}

pub fn decide_identity(
    incoming: &ProbeSnapshot,
    existing: Option<&ProbeSnapshot>,
) -> IdentityDecision {
    if !incoming.playable {
        return IdentityDecision::Unplayable;
    }
    let Some(existing) = existing else {
        return IdentityDecision::Accept;
    };
    if incoming.path == existing.path {
        return IdentityDecision::Accept;
    }
    let incoming_score = keeper_score(incoming);
    let existing_score = keeper_score(existing);
    if incoming.format == existing.format {
        let take_incoming = incoming_score > existing_score;
        let (keep, drop) = if take_incoming {
            (incoming, existing)
        } else {
            (existing, incoming)
        };
        return IdentityDecision::RejectSameFormat {
            keep_path: keep.path.clone(),
            drop_path: drop.path.clone(),
            reason: explain_keeper(keep, drop),
            keep_score: keeper_score(keep),
            drop_score: keeper_score(drop),
        };
    }
    let take_incoming = incoming_score >= existing_score;
    let (keep, drop) = if take_incoming {
        (incoming, existing)
    } else {
        (existing, incoming)
    };
    IdentityDecision::DemoteLoser {
        keeper_path: keep.path.clone(),
        loser_path: drop.path.clone(),
        reason: explain_keeper(keep, drop),
        keep_score: keeper_score(keep),
        drop_score: keeper_score(drop),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{AudioTags, ProbeSnapshot};

    fn snap(path: &str, format: &str) -> ProbeSnapshot {
        ProbeSnapshot {
            path: path.into(),
            playable: true,
            unplayable_reason: None,
            pcm_sha256: Some("same".into()),
            fingerprint: vec![1],
            identity_hint: "same".into(),
            format: format.into(),
            codec: format.into(),
            sample_rate: 44100,
            channels: 2,
            bits_per_sample: 16,
            duration_secs: 120.0,
            tags: AudioTags::default(),
        }
    }

    #[test]
    fn unplayable_stays_unplayable() {
        let mut incoming = snap("/a.wav", "wav");
        incoming.playable = false;
        assert!(matches!(
            decide_identity(&incoming, None),
            IdentityDecision::Unplayable
        ));
    }

    #[test]
    fn first_copy_of_a_work_is_accepted() {
        assert!(matches!(
            decide_identity(&snap("/inbox/a.wav", "wav"), None),
            IdentityDecision::Accept
        ));
    }

    #[test]
    fn same_format_duplicate_is_rejected() {
        let decision = decide_identity(
            &snap("/inbox/b.wav", "wav"),
            Some(&snap("/collection/a.wav", "wav")),
        );
        match decision {
            IdentityDecision::RejectSameFormat { reason, .. } => {
                assert!(reason.contains("Kept"));
                assert!(reason.contains("a.wav"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn different_format_loser_is_demoted_not_deleted() {
        let mut incoming = snap("/inbox/a.wav", "wav");
        incoming.tags = AudioTags {
            has_cover: true,
            title: Some("Night".into()),
            artist: Some("Dusk".into()),
            ..AudioTags::default()
        };
        let mut existing = snap("/collection/a.m4a", "m4a");
        existing.tags = AudioTags {
            has_cover: false,
            title: Some("Night".into()),
            ..AudioTags::default()
        };
        match decide_identity(&incoming, Some(&existing)) {
            IdentityDecision::DemoteLoser {
                keeper_path,
                loser_path,
                reason,
                ..
            } => {
                assert_eq!(keeper_path, "/inbox/a.wav");
                assert_eq!(loser_path, "/collection/a.m4a");
                assert!(reason.contains("Kept a.wav"));
                assert!(reason.contains("cover art"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn near_miss_sits_between_same_work_and_different() {
        assert_eq!(
            classify_comparison(WorkComparison {
                same: true,
                similarity: 1.0
            }),
            MatchClass::Same
        );
        assert_eq!(
            classify_comparison(WorkComparison {
                same: false,
                similarity: 0.9
            }),
            MatchClass::Same
        );
        assert_eq!(
            classify_comparison(WorkComparison {
                same: false,
                similarity: 0.78
            }),
            MatchClass::NearMiss
        );
        assert_eq!(
            classify_comparison(WorkComparison {
                same: false,
                similarity: 0.2
            }),
            MatchClass::Different
        );
    }
}
