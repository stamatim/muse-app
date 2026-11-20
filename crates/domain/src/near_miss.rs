use serde::{Deserialize, Serialize};

use crate::error::DomainError;
use crate::fs;
use crate::types::{NearMissMatch, ResolvedSettings};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NearMissDecision {
    Same,
    Distinct,
    Dismiss,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NearMissRecord {
    pub path: String,
    pub candidate: String,
    pub similarity: f64,
    #[serde(default)]
    pub reason: String,
    #[serde(default = "pending_status")]
    pub status: String,
}

fn pending_status() -> String {
    "pending".into()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct NearMissStore {
    #[serde(default)]
    records: Vec<NearMissRecord>,
}

pub fn near_miss_store_path(settings: &ResolvedSettings) -> std::path::PathBuf {
    settings.muse_dir.join("near-misses.yaml")
}

pub fn pair_key(left: &str, right: &str) -> String {
    let mut pair = [left, right];
    pair.sort();
    pair.join("\0")
}

pub fn same_pair(left: &NearMissMatch, right: &NearMissMatch) -> bool {
    pair_key(&left.path, &left.candidate) == pair_key(&right.path, &right.candidate)
}

fn record_pair(record: &NearMissRecord) -> NearMissMatch {
    NearMissMatch {
        path: record.path.clone(),
        candidate: record.candidate.clone(),
        similarity: record.similarity,
    }
}

#[allow(dead_code)]
pub fn is_reviewed_pair(record: &NearMissRecord) -> bool {
    record.status != "pending"
}

pub fn upsert_near_miss(
    records: &[NearMissRecord],
    incoming: NearMissRecord,
) -> Vec<NearMissRecord> {
    let match_of = record_pair(&incoming);
    let mut next: Vec<_> = records
        .iter()
        .filter(|item| !same_pair(&record_pair(item), &match_of))
        .cloned()
        .collect();
    next.push(incoming);
    next
}

pub fn decide_near_miss(
    records: &[NearMissRecord],
    match_: &NearMissMatch,
    decision: NearMissDecision,
) -> Vec<NearMissRecord> {
    let status = match decision {
        NearMissDecision::Same => "same",
        NearMissDecision::Distinct => "distinct",
        NearMissDecision::Dismiss => "dismissed",
    };
    records
        .iter()
        .cloned()
        .map(|mut item| {
            if same_pair(&record_pair(&item), match_) {
                item.status = status.into();
            }
            item
        })
        .collect()
}

pub fn pending_near_misses(records: &[NearMissRecord]) -> Vec<NearMissRecord> {
    records
        .iter()
        .filter(|item| item.status == "pending")
        .cloned()
        .collect()
}

pub fn should_report_near_miss(records: &[NearMissRecord], match_: &NearMissMatch) -> bool {
    match records
        .iter()
        .find(|item| same_pair(&record_pair(item), match_))
    {
        Some(existing) => existing.status == "pending",
        None => true,
    }
}

pub fn read_near_misses(settings: &ResolvedSettings) -> Result<Vec<NearMissRecord>, DomainError> {
    let path = near_miss_store_path(settings);
    if !fs::exists(&path) {
        return Ok(Vec::new());
    }
    let raw = fs::read_text(&path)?;
    let parsed: serde_yaml::Value = serde_yaml::from_str(&raw).unwrap_or(serde_yaml::Value::Null);
    let list = if parsed.is_sequence() {
        serde_yaml::from_value::<Vec<NearMissRecord>>(parsed).unwrap_or_default()
    } else {
        serde_yaml::from_value::<NearMissStore>(parsed)
            .map(|store| store.records)
            .unwrap_or_default()
    };
    Ok(list
        .into_iter()
        .filter(|item| !item.path.is_empty() && !item.candidate.is_empty())
        .collect())
}

pub fn write_near_misses(
    settings: &ResolvedSettings,
    records: &[NearMissRecord],
) -> Result<(), DomainError> {
    fs::mkdirp(&settings.muse_dir)?;
    let body = serde_yaml::to_string(&NearMissStore {
        records: records.to_vec(),
    })?;
    fs::write_text(near_miss_store_path(settings), body)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair() -> NearMissRecord {
        NearMissRecord {
            path: "/inbox/edit.wav".into(),
            candidate: "/inbox/master.wav".into(),
            similarity: 0.78,
            reason: "Possible match".into(),
            status: "pending".into(),
        }
    }

    fn as_match(record: &NearMissRecord) -> NearMissMatch {
        NearMissMatch {
            path: record.path.clone(),
            candidate: record.candidate.clone(),
            similarity: record.similarity,
        }
    }

    #[test]
    fn pending_pairs_stay_visible_reviewed_pairs_do_not_reflag() {
        let pair = pair();
        let match_ = as_match(&pair);
        assert!(should_report_near_miss(&[], &match_));
        let stored = upsert_near_miss(&[], pair.clone());
        assert_eq!(pending_near_misses(&stored).len(), 1);
        let distinct = decide_near_miss(&stored, &match_, NearMissDecision::Distinct);
        assert!(pending_near_misses(&distinct).is_empty());
        assert!(!should_report_near_miss(&distinct, &match_));
        assert!(!should_report_near_miss(
            &decide_near_miss(&stored, &match_, NearMissDecision::Dismiss),
            &match_
        ));
        assert!(!should_report_near_miss(
            &decide_near_miss(&stored, &match_, NearMissDecision::Same),
            &match_
        ));
    }

    #[test]
    fn upsert_replaces_the_same_pair_regardless_of_path_order() {
        let pair = pair();
        let flipped = NearMissRecord {
            path: pair.candidate.clone(),
            candidate: pair.path.clone(),
            similarity: 0.81,
            reason: pair.reason.clone(),
            status: "pending".into(),
        };
        let next = upsert_near_miss(&[pair], flipped);
        assert_eq!(next.len(), 1);
        assert_eq!(next[0].similarity, 0.81);
    }
}
