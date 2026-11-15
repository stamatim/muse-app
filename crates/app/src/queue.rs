//! Pure play-queue model. Port of `apps/desktop/src/play-queue.ts`.
//!
//! One track plays; Next up is Play Next inserts, then the list remainder,
//! then Add to Queue. Shuffle rebuilds only the remainder. Persistence uses
//! `queue.json` beside `settings.json`, same shape as the gpuix app.

use std::collections::HashSet;
use std::path::Path;

use muse_domain::{load_play_queue, save_play_queue, PlayQueue as PersistQueue};
use muse_player::Snapshot;
use serde_json::{Map, Value};

pub const HISTORY_MAX: usize = 64;
pub const END_EPS_SECS: f64 = 0.08;
pub const PREV_RESTART_SECS: f64 = 3.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RepeatMode {
    Off,
    All,
    One,
}

impl RepeatMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::All => "all",
            Self::One => "one",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "all" => Self::All,
            "one" => Self::One,
            _ => Self::Off,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Queue {
    pub current: Option<String>,
    /// Play Next inserts. Always ahead of the list remainder.
    pub ahead: Vec<String>,
    /// List remainder after current. Shuffle rebuilds only this.
    pub next: Vec<String>,
    /// Add to Queue appends. Always after the list remainder.
    pub queued: Vec<String>,
    /// Playable list order when the user started playback (sort/search).
    pub context: Vec<String>,
    pub history: Vec<String>,
    pub shuffle: bool,
    pub repeat: RepeatMode,
    pub seed: u32,
    /// Unknown keys from gpuix `queue.json`. Written back so neither app strips them.
    pub extra: Map<String, Value>,
}

pub fn empty_queue(seed: u32) -> Queue {
    Queue {
        current: None,
        ahead: Vec::new(),
        next: Vec::new(),
        queued: Vec::new(),
        context: Vec::new(),
        history: Vec::new(),
        shuffle: false,
        repeat: RepeatMode::Off,
        seed,
        extra: Map::new(),
    }
}

impl Default for Queue {
    fn default() -> Self {
        empty_queue(1)
    }
}

fn as_paths(value: Option<&Vec<String>>) -> Vec<String> {
    value.cloned().unwrap_or_default()
}

fn persist_seed(seed: Option<f64>) -> u32 {
    match seed {
        Some(value) if value.is_finite() => value as u32,
        _ => 1,
    }
}

/// Snapshot written to `queue.json`. Paths are the same identifiers the TS app uses.
pub fn snapshot_queue(queue: &Queue) -> PersistQueue {
    PersistQueue {
        current: queue.current.clone(),
        ahead: Some(queue.ahead.clone()),
        next: Some(queue.next.clone()),
        queued: Some(queue.queued.clone()),
        context: Some(queue.context.clone()),
        history: Some(queue.history.clone()),
        shuffle: Some(queue.shuffle),
        repeat: Some(queue.repeat.as_str().to_string()),
        seed: Some(f64::from(queue.seed)),
        extra: queue.extra.clone(),
    }
}

/// Restore a gpuix/kit `queue.json` (or the legacy `settings.json` `queue` object).
/// Missing, unknown, or unplayable paths are dropped; a missing snapshot is empty.
pub fn restore_queue(snap: Option<&PersistQueue>, playable: impl Fn(&str) -> bool) -> Queue {
    let Some(snap) = snap else {
        return empty_queue(1);
    };
    prune_queue(
        Queue {
            current: snap.current.clone(),
            ahead: as_paths(snap.ahead.as_ref()),
            next: as_paths(snap.next.as_ref()),
            queued: as_paths(snap.queued.as_ref()),
            context: as_paths(snap.context.as_ref()),
            history: as_paths(snap.history.as_ref()),
            shuffle: snap.shuffle.unwrap_or(false),
            repeat: RepeatMode::parse(snap.repeat.as_deref().unwrap_or("")),
            seed: persist_seed(snap.seed),
            extra: snap.extra.clone(),
        },
        playable,
    )
}

/// Load `path` if present; otherwise `fallback` (legacy in-settings queue).
/// Corrupt or missing files become an empty queue. `playable` None or empty
/// keeps every path (failed or still-empty library); a non-empty set prunes.
pub fn load_persisted_queue(
    path: Option<&Path>,
    fallback: Option<&PersistQueue>,
    playable: Option<&HashSet<String>>,
) -> Queue {
    let from_file = path.and_then(load_play_queue);
    let snap = from_file.as_ref().or(fallback);
    match playable {
        Some(set) if !set.is_empty() => restore_queue(snap, |path| set.contains(path)),
        _ => restore_queue(snap, |_| true),
    }
}

pub fn save_queue_file(queue: &Queue, path: &Path) -> Result<(), muse_domain::DomainError> {
    save_play_queue(&snapshot_queue(queue), path)
}

#[derive(Clone, Debug, PartialEq)]
pub struct QueueStep {
    pub queue: Queue,
    pub play: Option<String>,
    pub ended: bool,
}

pub struct AdvanceOpts {
    /// User Next. Skip Repeat One so the same track is not replayed.
    pub manual: bool,
}

/// Deterministic 32-bit PRNG (Mulberry32).
pub fn mulberry32(seed: u32) -> impl FnMut() -> f64 {
    let mut a = seed;
    move || {
        a = a.wrapping_add(0x6d2b79f5);
        let mut t = a;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

pub fn shuffle_paths(paths: &[String], seed: u32) -> Vec<String> {
    let mut next = paths.to_vec();
    let mut rand = mulberry32(seed);
    for i in (1..next.len()).rev() {
        let j = (rand() * (i + 1) as f64).floor() as usize;
        next.swap(i, j);
    }
    next
}

pub fn remainder_after(
    context: &[String],
    current: Option<&str>,
    shuffle: bool,
    seed: u32,
) -> Vec<String> {
    let Some(current) = current else {
        return if shuffle {
            shuffle_paths(context, seed)
        } else {
            context.to_vec()
        };
    };
    let rest: Vec<String> = context
        .iter()
        .filter(|path| path.as_str() != current)
        .cloned()
        .collect();
    if shuffle {
        return shuffle_paths(&rest, seed);
    }
    match context.iter().position(|path| path.as_str() == current) {
        Some(index) => context[index + 1..].to_vec(),
        None => rest,
    }
}

fn push_history(history: &[String], path: Option<&str>) -> Vec<String> {
    let Some(path) = path else {
        return history.to_vec();
    };
    let mut next = history.to_vec();
    next.push(path.to_string());
    if next.len() > HISTORY_MAX {
        next[next.len() - HISTORY_MAX..].to_vec()
    } else {
        next
    }
}

#[allow(dead_code)]
fn replace_path(paths: &[String], from: &str, to: &str) -> Vec<String> {
    paths
        .iter()
        .map(|path| {
            if path == from {
                to.to_string()
            } else {
                path.clone()
            }
        })
        .collect()
}

pub fn upcoming(queue: &Queue) -> Vec<String> {
    let mut paths = Vec::with_capacity(queue.ahead.len() + queue.next.len() + queue.queued.len());
    paths.extend(queue.ahead.iter().cloned());
    paths.extend(queue.next.iter().cloned());
    paths.extend(queue.queued.iter().cloned());
    paths
}

fn split_upcoming(queue: Queue, paths: Vec<String>, ahead_len: usize, next_len: usize) -> Queue {
    let ahead_len = ahead_len.min(paths.len());
    let next_end = (ahead_len + next_len).min(paths.len());
    Queue {
        ahead: paths[..ahead_len].to_vec(),
        next: paths[ahead_len..next_end].to_vec(),
        queued: paths[next_end..].to_vec(),
        ..queue
    }
}

pub fn prune_queue(queue: Queue, playable: impl Fn(&str) -> bool) -> Queue {
    let keep = playable;
    let current = queue
        .current
        .as_deref()
        .filter(|path| keep(path))
        .map(ToOwned::to_owned);
    let ahead: Vec<String> = queue
        .ahead
        .iter()
        .filter(|path| keep(path))
        .cloned()
        .collect();
    let next: Vec<String> = queue
        .next
        .iter()
        .filter(|path| keep(path))
        .cloned()
        .collect();
    let queued: Vec<String> = queue
        .queued
        .iter()
        .filter(|path| keep(path))
        .cloned()
        .collect();
    let context: Vec<String> = queue
        .context
        .iter()
        .filter(|path| keep(path))
        .cloned()
        .collect();
    let history: Vec<String> = queue
        .history
        .iter()
        .filter(|path| keep(path))
        .cloned()
        .collect();
    if current == queue.current
        && ahead.len() == queue.ahead.len()
        && next.len() == queue.next.len()
        && queued.len() == queue.queued.len()
        && context.len() == queue.context.len()
        && history.len() == queue.history.len()
    {
        return queue;
    }
    Queue {
        current,
        ahead,
        next,
        queued,
        context,
        history,
        ..queue
    }
}

pub fn play_from_list(queue: Queue, path: String, context: Vec<String>) -> Queue {
    let next = remainder_after(&context, Some(&path), queue.shuffle, queue.seed);
    Queue {
        current: Some(path),
        context,
        ahead: Vec::new(),
        queued: Vec::new(),
        next,
        history: Vec::new(),
        ..queue
    }
}

pub fn queue_play_next(queue: Queue, paths: &[String]) -> Queue {
    if paths.is_empty() {
        return queue;
    }
    if queue.current.is_none() {
        let (first, rest) = paths.split_first().unwrap();
        let mut ahead = rest.to_vec();
        ahead.extend(queue.ahead);
        return Queue {
            current: Some(first.clone()),
            ahead,
            ..queue
        };
    }
    let mut ahead = paths.to_vec();
    ahead.extend(queue.ahead);
    Queue { ahead, ..queue }
}

pub fn queue_add(mut queue: Queue, paths: &[String]) -> Queue {
    if paths.is_empty() {
        return queue;
    }
    queue.queued.extend(paths.iter().cloned());
    queue
}

fn first_playable<'a>(
    paths: &'a [String],
    playable: impl Fn(&str) -> bool,
) -> Option<(&'a str, Vec<String>)> {
    for (i, path) in paths.iter().enumerate() {
        if playable(path) {
            return Some((path.as_str(), paths[i + 1..].to_vec()));
        }
    }
    None
}

fn take_from_zone(clean: &Queue, zone: &str, playable: impl Fn(&str) -> bool) -> Option<QueueStep> {
    let source = match zone {
        "ahead" => &clean.ahead,
        "next" => &clean.next,
        "queued" => &clean.queued,
        _ => return None,
    };
    let (path, rest) = first_playable(source, playable)?;
    let mut queue = clean.clone();
    queue.current = Some(path.to_string());
    match zone {
        "ahead" => queue.ahead = rest,
        "next" => queue.next = rest,
        "queued" => queue.queued = rest,
        _ => {}
    }
    queue.history = push_history(&clean.history, clean.current.as_deref());
    Some(QueueStep {
        queue,
        play: Some(path.to_string()),
        ended: false,
    })
}

pub fn advance_queue(
    queue: Queue,
    playable: impl Fn(&str) -> bool,
    opts: Option<AdvanceOpts>,
) -> QueueStep {
    let playable = &playable;
    let clean = prune_queue(queue, playable);
    let manual = opts.as_ref().is_some_and(|opts| opts.manual);
    if !manual
        && clean.repeat == RepeatMode::One
        && clean.current.as_deref().is_some_and(|path| playable(path))
    {
        return QueueStep {
            play: clean.current.clone(),
            queue: clean,
            ended: false,
        };
    }
    if let Some(step) = take_from_zone(&clean, "ahead", playable) {
        return step;
    }
    if let Some(step) = take_from_zone(&clean, "next", playable) {
        return step;
    }
    if let Some(step) = take_from_zone(&clean, "queued", playable) {
        return step;
    }
    if clean.repeat == RepeatMode::All && !clean.context.is_empty() {
        let wrapped = remainder_after(&clean.context, None, clean.shuffle, clean.seed + 1);
        let filtered: Vec<String> = wrapped
            .into_iter()
            .filter(|path| {
                clean.current.as_deref() != Some(path.as_str()) || clean.context.len() == 1
            })
            .collect();
        if let Some((path, rest)) = first_playable(&filtered, playable) {
            return QueueStep {
                queue: Queue {
                    current: Some(path.to_string()),
                    ahead: Vec::new(),
                    next: rest,
                    queued: Vec::new(),
                    seed: if clean.shuffle {
                        clean.seed + 1
                    } else {
                        clean.seed
                    },
                    history: push_history(&clean.history, clean.current.as_deref()),
                    ..clean
                },
                play: Some(path.to_string()),
                ended: false,
            };
        }
    }
    QueueStep {
        queue: Queue {
            ahead: Vec::new(),
            next: Vec::new(),
            queued: Vec::new(),
            ..clean
        },
        play: None,
        ended: true,
    }
}

pub fn retreat_queue(
    queue: Queue,
    playable: impl Fn(&str) -> bool,
    position_secs: f64,
) -> QueueStep {
    let playable = &playable;
    let clean = prune_queue(queue, playable);
    if clean.current.as_deref().is_some_and(|path| playable(path))
        && position_secs > PREV_RESTART_SECS
    {
        return QueueStep {
            play: clean.current.clone(),
            queue: clean,
            ended: false,
        };
    }
    for i in (0..clean.history.len()).rev() {
        let path = &clean.history[i];
        if !playable(path) {
            continue;
        }
        let leftover = clean.history[..i].to_vec();
        let mut ahead = clean.ahead.clone();
        if let Some(current) = &clean.current {
            ahead.insert(0, current.clone());
        }
        return QueueStep {
            queue: Queue {
                current: Some(path.clone()),
                ahead,
                history: leftover,
                ..clean.clone()
            },
            play: Some(path.clone()),
            ended: false,
        };
    }
    if let Some(current) = &clean.current {
        if !clean.context.is_empty() {
            let index = clean.context.iter().position(|path| path == current);
            let prev = match index {
                Some(0) if clean.repeat == RepeatMode::All => clean.context.last(),
                Some(index) if index > 0 => Some(&clean.context[index - 1]),
                _ => None,
            };
            if let Some(prev) = prev {
                if playable(prev) && prev != current {
                    let prev = prev.clone();
                    let mut ahead = clean.ahead.clone();
                    ahead.insert(0, current.clone());
                    return QueueStep {
                        queue: Queue {
                            current: Some(prev.clone()),
                            ahead,
                            ..clean
                        },
                        play: Some(prev),
                        ended: false,
                    };
                }
            }
        }
    }
    QueueStep {
        play: clean.current.clone(),
        queue: clean,
        ended: false,
    }
}

pub fn jump_queued(queue: Queue, index: usize) -> QueueStep {
    let paths = upcoming(&queue);
    let Some(path) = paths.get(index).cloned() else {
        return QueueStep {
            play: queue.current.clone(),
            queue,
            ended: false,
        };
    };
    let leftover = paths[index + 1..].to_vec();
    let mut ahead_len = queue.ahead.len();
    let mut next_len = queue.next.len();
    if index < ahead_len {
        ahead_len -= index + 1;
    } else if index < ahead_len + next_len {
        next_len = ahead_len + next_len - index - 1;
        ahead_len = 0;
    } else {
        ahead_len = 0;
        next_len = 0;
    }
    let history = push_history(&queue.history, queue.current.as_deref());
    QueueStep {
        queue: Queue {
            current: Some(path.clone()),
            history,
            ..split_upcoming(queue, leftover, ahead_len, next_len)
        },
        play: Some(path),
        ended: false,
    }
}

pub fn remove_queued(queue: Queue, index: usize) -> Queue {
    let paths = upcoming(&queue);
    if index >= paths.len() {
        return queue;
    }
    let leftover: Vec<String> = paths
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != index)
        .map(|(_, path)| path.clone())
        .collect();
    let mut ahead_len = queue.ahead.len();
    let mut next_len = queue.next.len();
    if index < ahead_len {
        ahead_len -= 1;
    } else if index < ahead_len + next_len {
        next_len -= 1;
    }
    split_upcoming(queue, leftover, ahead_len, next_len)
}

pub fn move_queued(queue: Queue, index: usize, delta: i32) -> Queue {
    let dest = index as i32 + delta;
    let mut paths = upcoming(&queue);
    if dest < 0 || index >= paths.len() || dest as usize >= paths.len() {
        return queue;
    }
    let item = paths.remove(index);
    paths.insert(dest as usize, item);
    split_upcoming(queue.clone(), paths, queue.ahead.len(), queue.next.len())
}

pub fn clear_queued(queue: Queue) -> Queue {
    Queue {
        ahead: Vec::new(),
        next: Vec::new(),
        queued: Vec::new(),
        ..queue
    }
}

pub fn set_shuffle(queue: Queue, shuffle: bool) -> Queue {
    if queue.shuffle == shuffle {
        return queue;
    }
    let seed = if shuffle { queue.seed + 1 } else { queue.seed };
    let next = remainder_after(&queue.context, queue.current.as_deref(), shuffle, seed);
    Queue {
        shuffle,
        seed,
        next,
        ..queue
    }
}

pub fn cycle_repeat(queue: Queue) -> Queue {
    Queue {
        repeat: match queue.repeat {
            RepeatMode::Off => RepeatMode::All,
            RepeatMode::All => RepeatMode::One,
            RepeatMode::One => RepeatMode::Off,
        },
        ..queue
    }
}

#[allow(dead_code)]
pub fn retarget_queue(queue: Queue, from: &str, to: &str) -> Queue {
    if from == to {
        return queue;
    }
    Queue {
        current: queue
            .current
            .map(|path| if path == from { to.to_string() } else { path }),
        ahead: replace_path(&queue.ahead, from, to),
        next: replace_path(&queue.next, from, to),
        queued: replace_path(&queue.queued, from, to),
        context: replace_path(&queue.context, from, to),
        history: replace_path(&queue.history, from, to),
        ..queue
    }
}

pub fn drop_queue_path(queue: Queue, path: &str) -> Queue {
    prune_queue(queue, |entry| entry != path)
}

pub fn repeat_label(repeat: RepeatMode) -> &'static str {
    match repeat {
        RepeatMode::One => "Repeat one",
        RepeatMode::All => "Repeat all",
        RepeatMode::Off => "Repeat off",
    }
}

/// Natural end — not a user pause. Pause leaves position short of duration.
pub fn track_ended(prev: &Snapshot, next: &Snapshot) -> bool {
    let Some(next_path) = next.path.as_deref() else {
        return false;
    };
    if next.ended && !prev.ended && prev.playing && prev.path.as_deref() == Some(next_path) {
        return true;
    }
    if next.playing {
        return false;
    }
    if !prev.playing || prev.path.as_deref() != Some(next_path) {
        return false;
    }
    let duration = next.duration_secs;
    if !duration.is_finite() || duration <= 0.0 {
        return false;
    }
    next.position_secs >= duration - END_EPS_SECS
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn yes(_: &str) -> bool {
        true
    }

    fn only<'a>(ok: &'a [&'a str]) -> impl Fn(&str) -> bool + 'a {
        move |path| ok.contains(&path)
    }

    #[test]
    fn playing_from_a_list_queues_the_remainder_in_sort_order() {
        let list = vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()];
        let started = play_from_list(empty_queue(1), "/b".into(), list.clone());
        assert_eq!(started.current.as_deref(), Some("/b"));
        assert_eq!(started.context, list);
        assert_eq!(upcoming(&started), vec!["/c", "/d"]);
    }

    #[test]
    fn play_next_inserts_ahead_of_add_to_queue() {
        let mut queue = play_from_list(empty_queue(1), "/a".into(), vec!["/a".into(), "/b".into()]);
        queue = queue_add(queue, &["/z".into()]);
        queue = queue_play_next(queue, &["/x".into(), "/y".into()]);
        assert_eq!(upcoming(&queue), vec!["/x", "/y", "/b", "/z"]);
    }

    #[test]
    fn play_next_with_nothing_current_starts_the_first_path() {
        let started = queue_play_next(empty_queue(1), &["/a".into(), "/b".into()]);
        assert_eq!(started.current.as_deref(), Some("/a"));
        assert_eq!(upcoming(&started), vec!["/b"]);
    }

    #[test]
    fn advance_walks_next_then_stops_when_repeat_is_off() {
        let queue = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into()],
        );
        let mid = advance_queue(queue, yes, None);
        assert_eq!(mid.play.as_deref(), Some("/b"));
        assert!(!mid.ended);
        let last = advance_queue(mid.queue, yes, None);
        assert_eq!(last.play.as_deref(), Some("/c"));
        let done = advance_queue(last.queue, yes, None);
        assert!(done.play.is_none());
        assert!(done.ended);
        assert_eq!(done.queue.current.as_deref(), Some("/c"));
    }

    #[test]
    fn repeat_one_replays_the_current_path() {
        let mut queue = play_from_list(empty_queue(1), "/a".into(), vec!["/a".into(), "/b".into()]);
        queue = cycle_repeat(cycle_repeat(queue));
        assert_eq!(queue.repeat, RepeatMode::One);
        let step = advance_queue(queue, yes, None);
        assert_eq!(step.play.as_deref(), Some("/a"));
        assert_eq!(step.queue.next, vec!["/b"]);
    }

    #[test]
    fn manual_next_skips_repeat_one() {
        let mut queue = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into()],
        );
        queue = cycle_repeat(cycle_repeat(queue));
        let step = advance_queue(queue, yes, Some(AdvanceOpts { manual: true }));
        assert_eq!(step.play.as_deref(), Some("/b"));
        assert_eq!(upcoming(&step.queue), vec!["/c"]);
        let again = advance_queue(step.queue, yes, None);
        assert_eq!(again.play.as_deref(), Some("/b"));
    }

    #[test]
    fn shuffle_remainder_is_deterministic_for_a_seed() {
        let ctx = vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()];
        let a = remainder_after(&ctx, Some("/a"), true, 42);
        let b = remainder_after(&ctx, Some("/a"), true, 42);
        let c = remainder_after(&ctx, Some("/a"), true, 43);
        assert_eq!(a, b);
        assert_ne!(a, vec!["/b".to_string(), "/c".into(), "/d".into()]);
        let mut sorted = a.clone();
        sorted.sort();
        assert_eq!(sorted, vec!["/b", "/c", "/d"]);
        assert_ne!(c, a);
        assert_eq!(shuffle_paths(&["/a".into(), "/b".into()], 1).len(), 2);
    }

    #[test]
    fn turning_shuffle_on_rebuilds_next_from_the_leftover_context() {
        let list = play_from_list(
            empty_queue(3),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()],
        );
        let shuffled = set_shuffle(list, true);
        assert!(shuffled.shuffle);
        assert_eq!(shuffled.next.len(), 3);
        assert!(!shuffled.next.iter().any(|path| path == "/a"));
        assert_eq!(set_shuffle(shuffled, false).next, vec!["/b", "/c", "/d"]);
    }

    #[test]
    fn shuffle_keeps_play_next_and_add_to_queue_items() {
        let mut queue = play_from_list(
            empty_queue(3),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()],
        );
        queue = queue_add(queue, &["/z".into()]);
        queue = queue_play_next(queue, &["/x".into()]);
        assert_eq!(upcoming(&queue), vec!["/x", "/b", "/c", "/d", "/z"]);
        let shuffled = set_shuffle(queue, true);
        let up = upcoming(&shuffled);
        assert_eq!(up.first().map(String::as_str), Some("/x"));
        assert_eq!(up.last().map(String::as_str), Some("/z"));
        let mut middle = up[1..up.len() - 1].to_vec();
        middle.sort();
        assert_eq!(middle, vec!["/b", "/c", "/d"]);
        assert!(!up.iter().any(|path| path == "/a"));
        let restored = set_shuffle(shuffled, false);
        assert_eq!(restored.ahead, vec!["/x"]);
        assert_eq!(restored.next, vec!["/b", "/c", "/d"]);
        assert_eq!(restored.queued, vec!["/z"]);
    }

    #[test]
    fn jumping_an_upcoming_row_plays_it_and_drops_the_ones_before_it() {
        let queue = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()],
        );
        let jump = jump_queued(queue, 1);
        assert_eq!(jump.play.as_deref(), Some("/c"));
        assert_eq!(jump.queue.next, vec!["/d"]);
        assert_eq!(jump.queue.history, vec!["/a"]);
    }

    #[test]
    fn remove_and_reorder_only_touch_the_upcoming_list() {
        let mut queue = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into(), "/d".into()],
        );
        queue = move_queued(queue, 2, -2);
        assert_eq!(upcoming(&queue), vec!["/d", "/b", "/c"]);
        queue = remove_queued(queue, 1);
        assert_eq!(upcoming(&queue), vec!["/d", "/c"]);
        assert!(clear_queued(queue.clone()).next.is_empty());
        assert_eq!(move_queued(queue.clone(), 0, -1), queue);
    }

    #[test]
    fn previous_walks_history_then_the_list() {
        let started = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into()],
        );
        let mid = advance_queue(started, yes, None);
        let back = retreat_queue(mid.queue, yes, 0.0);
        assert_eq!(back.play.as_deref(), Some("/a"));
        assert_eq!(
            upcoming(&back.queue).first().map(String::as_str),
            Some("/b")
        );
        let from_list = retreat_queue(
            play_from_list(
                empty_queue(1),
                "/b".into(),
                vec!["/a".into(), "/b".into(), "/c".into()],
            ),
            yes,
            0.0,
        );
        assert_eq!(from_list.play.as_deref(), Some("/a"));
    }

    #[test]
    fn previous_restarts_the_current_track_after_the_restart_threshold() {
        let queue = play_from_list(
            empty_queue(1),
            "/b".into(),
            vec!["/a".into(), "/b".into(), "/c".into()],
        );
        let restart = retreat_queue(queue.clone(), yes, 3.1);
        assert_eq!(restart.play.as_deref(), Some("/b"));
        assert_eq!(upcoming(&restart.queue), vec!["/c"]);
        assert_eq!(PREV_RESTART_SECS, 3.0);
        assert_eq!(
            retreat_queue(queue.clone(), yes, 3.0).play.as_deref(),
            Some("/a")
        );
        assert_eq!(retreat_queue(queue, yes, 0.0).play.as_deref(), Some("/a"));
    }

    #[test]
    fn unplayable_and_missing_paths_are_skipped() {
        let queue = play_from_list(
            empty_queue(1),
            "/a".into(),
            vec!["/a".into(), "/gone".into(), "/c".into()],
        );
        let step = advance_queue(queue.clone(), only(&["/a", "/c"]), None);
        assert_eq!(step.play.as_deref(), Some("/c"));
        assert!(step.queue.next.is_empty());
        let pruned = prune_queue(queue.clone(), only(&["/a"]));
        assert!(pruned.next.is_empty());
        assert_eq!(drop_queue_path(queue, "/c").next, vec!["/gone"]);
    }

    #[test]
    fn restore_prunes_dead_paths_and_clamps_repeat() {
        let snap = PersistQueue {
            current: Some("/dead".into()),
            next: Some(vec!["/a".into(), "/dead".into()]),
            context: Some(vec!["/a".into(), "/dead".into()]),
            history: Some(vec!["/dead".into()]),
            shuffle: Some(true),
            repeat: Some("nope".into()),
            seed: Some(9.0),
            ahead: None,
            queued: None,
            extra: Default::default(),
        };
        let restored = restore_queue(Some(&snap), only(&["/a"]));
        assert!(restored.current.is_none());
        assert_eq!(restored.next, vec!["/a"]);
        assert_eq!(restored.repeat, RepeatMode::Off);
        assert_eq!(restore_queue(None, yes), empty_queue(1));
        assert_eq!(snapshot_queue(&restored).seed, Some(9.0));
    }

    #[test]
    fn queue_json_round_trips_and_skips_missing_corrupt_and_stale() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue.json");
        let mut queue = play_from_list(
            empty_queue(7),
            "/a".into(),
            vec!["/a".into(), "/b".into(), "/c".into()],
        );
        queue = queue_add(queue, &["/z".into()]);
        save_queue_file(&queue, &path).unwrap();

        let loaded = load_persisted_queue(Some(&path), None, None);
        assert_eq!(loaded, queue);
        let disk = muse_domain::load_play_queue(&path).expect("queue.json");
        assert_eq!(disk.current.as_deref(), Some("/a"));
        assert_eq!(
            disk.next.as_deref(),
            Some(&["/b".to_string(), "/c".to_string()][..])
        );
        assert_eq!(disk.queued.as_deref(), Some(&["/z".to_string()][..]));
        assert_eq!(disk.seed, Some(7.0));
        assert_eq!(disk.repeat.as_deref(), Some("off"));

        let missing = dir.path().join("no-such.json");
        assert_eq!(
            load_persisted_queue(Some(&missing), None, None),
            empty_queue(1)
        );

        std::fs::write(&path, "{not json").unwrap();
        assert_eq!(
            load_persisted_queue(Some(&path), None, None),
            empty_queue(1)
        );
        std::fs::write(&path, "[1,2]").unwrap();
        assert_eq!(
            load_persisted_queue(Some(&path), None, None),
            empty_queue(1)
        );

        std::fs::write(
            &path,
            r#"{
              "current": "/gone.wav",
              "ahead": ["/a"],
              "next": ["/missing.aiff", "/b"],
              "queued": ["/nope"],
              "context": ["/a", "/gone.wav", "/b"],
              "history": ["/gone.wav"],
              "shuffle": false,
              "repeat": "all",
              "seed": 3
            }"#,
        )
        .unwrap();
        let keep: HashSet<String> = ["/a", "/b"].into_iter().map(str::to_string).collect();
        let pruned = load_persisted_queue(Some(&path), None, Some(&keep));
        assert_eq!(pruned.current, None);
        assert_eq!(pruned.ahead, vec!["/a"]);
        assert_eq!(pruned.next, vec!["/b"]);
        assert!(pruned.queued.is_empty());
        assert_eq!(pruned.context, vec!["/a", "/b"]);
        assert!(pruned.history.is_empty());
        assert_eq!(pruned.repeat, RepeatMode::All);
        assert_eq!(pruned.seed, 3);
    }

    #[test]
    fn loads_legacy_settings_queue_when_the_sidecar_is_missing() {
        let fallback = PersistQueue {
            current: Some("/a".into()),
            next: Some(vec!["/b".into()]),
            shuffle: Some(true),
            ahead: None,
            queued: None,
            context: None,
            history: None,
            repeat: Some("one".into()),
            seed: Some(2.0),
            extra: Default::default(),
        };
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("no-queue.json");
        let loaded = load_persisted_queue(Some(&missing), Some(&fallback), None);
        assert_eq!(loaded.current.as_deref(), Some("/a"));
        assert_eq!(loaded.next, vec!["/b"]);
        assert!(loaded.shuffle);
        assert_eq!(loaded.repeat, RepeatMode::One);
        assert_eq!(loaded.seed, 2);
    }

    #[test]
    fn extra_keys_round_trip_through_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue.json");
        std::fs::write(
            &path,
            r#"{
              "current": "/a",
              "next": ["/b"],
              "gpuixOnly": true,
              "nested": {"x": 1}
            }"#,
        )
        .unwrap();
        let loaded = load_persisted_queue(Some(&path), None, None);
        assert_eq!(
            loaded.extra.get("gpuixOnly"),
            Some(&serde_json::json!(true))
        );
        assert_eq!(
            loaded.extra.get("nested"),
            Some(&serde_json::json!({ "x": 1 }))
        );
        save_queue_file(&loaded, &path).unwrap();
        let disk = muse_domain::load_play_queue(&path).expect("queue.json");
        assert_eq!(disk.extra.get("gpuixOnly"), Some(&serde_json::json!(true)));
        assert_eq!(
            disk.extra.get("nested"),
            Some(&serde_json::json!({ "x": 1 }))
        );
        assert_eq!(disk.current.as_deref(), Some("/a"));
        assert_eq!(disk.next.as_deref(), Some(&["/b".to_string()][..]));
    }

    #[test]
    fn empty_or_failed_playable_set_does_not_prune() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue.json");
        std::fs::write(&path, r#"{"current":"/gone.wav","next":["/also.wav"]}"#).unwrap();
        let empty = HashSet::new();
        let kept = load_persisted_queue(Some(&path), None, Some(&empty));
        assert_eq!(kept.current.as_deref(), Some("/gone.wav"));
        assert_eq!(kept.next, vec!["/also.wav"]);
        let also = load_persisted_queue(Some(&path), None, None);
        assert_eq!(also.current.as_deref(), Some("/gone.wav"));
    }

    #[test]
    fn track_ended_fires_only_on_playing_to_stopped_at_duration() {
        fn snap(path: &str, playing: bool, ended: bool, position: f64, duration: f64) -> Snapshot {
            Snapshot {
                path: Some(path.into()),
                playing,
                ended,
                position_secs: position,
                duration_secs: duration,
                sample_rate: 44100,
                channels: 2,
                output_sample_rate: 44100,
                output_host: "silent".into(),
                volume: 1.0,
                speed: 1.0,
                visualizer: Default::default(),
                error: None,
            }
        }
        let playing = snap("/a", true, false, 10.0, 12.0);
        let ended = snap("/a", false, false, 12.0, 12.0);
        let paused = snap("/a", false, false, 4.0, 12.0);
        assert!(track_ended(&playing, &ended));
        assert!(!track_ended(&playing, &paused));
        assert!(!track_ended(&ended, &ended));
        assert!(!track_ended(
            &playing,
            &snap("/b", false, false, 12.0, 12.0)
        ));
        assert!(!track_ended(&playing, &snap("/a", true, false, 12.0, 12.0)));
        let unknown = snap("/a", false, true, 8.0, 0.0);
        assert!(track_ended(&snap("/a", true, false, 10.0, 0.0), &unknown));
        assert!(!track_ended(&unknown, &unknown));
    }
}
