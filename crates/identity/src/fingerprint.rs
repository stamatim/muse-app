use rusty_chromaprint::{match_fingerprints, Configuration, Fingerprinter};

pub trait FingerprinterSink {
    fn sample_rate(&self) -> u32;
    fn channels(&self) -> u32;
    fn samples(&self) -> &[i16];
}

pub fn fingerprint(audio: &impl FingerprinterSink) -> Vec<u32> {
    if audio.samples().is_empty() || audio.sample_rate() == 0 || audio.channels() == 0 {
        return Vec::new();
    }
    let config = Configuration::preset_test2();
    let mut printer = Fingerprinter::new(&config);
    if printer.start(audio.sample_rate(), audio.channels()).is_err() {
        return Vec::new();
    }
    printer.consume(audio.samples());
    printer.finish();
    printer.fingerprint().to_vec()
}

pub fn similarity(a: &[u32], b: &[u32]) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    if a == b {
        return 1.0;
    }
    let config = Configuration::preset_test2();
    if let Ok(segments) = match_fingerprints(a, b, &config) {
        if !segments.is_empty() {
            let matched: usize = segments.iter().map(|segment| segment.items_count).sum();
            let denom = a.len().min(b.len()).max(1);
            let coverage = matched as f64 / denom as f64;
            let mean_score: f64 =
                segments.iter().map(|segment| segment.score).sum::<f64>() / segments.len() as f64;
            return coverage.min(1.0) * mean_score.clamp(0.0, 1.0).max(0.5);
        }
    }
    hamming_similarity(a, b)
}

fn hamming_similarity(a: &[u32], b: &[u32]) -> f64 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    let mut diff = 0u64;
    for i in 0..n {
        diff += (a[i] ^ b[i]).count_ones() as u64;
    }
    1.0 - (diff as f64 / (n as f64 * 32.0))
}

/// Seconds between two fingerprint items, near enough.
const ITEM_SECS: f64 = 0.124;

/// A store may trim or pad silence, and an encoder adds a little of its own.
const MAX_SHIFT: usize = (2.0 / ITEM_SECS) as usize;

/// Too little audio to tell two recordings apart (about eight seconds).
const MIN_OVERLAP: usize = 64;

/// A steady tone gives the same few items whatever its pitch.
const MIN_DISTINCT: usize = 32;

/// The most bits that may differ, as a share, over any second and any three seconds.
///
/// Measured on one synthetic track: MP3 320, MP3 128, AAC and Opus re-encoded to MP3 stay under
/// 0.071 and 0.050. Another mix (a vocal 2 dB down, a kick 2 dB up, two muted words) is over 0.10
/// and 0.08. Encodes shifted by half an item fall between the two and count as different: a missed
/// match leaves two files alone, a wrong one moves a file.
const LIMITS: [(usize, f64); 2] = [(8, 0.09), (24, 0.07)];

/// Whether two fingerprints are of one recording from start to end, whatever it was encoded with.
/// An edit, another mix or another master is a different recording, however alike most of it is.
pub fn same_recording(a: &[u32], b: &[u32]) -> bool {
    let distinct = |items: &[u32]| items.iter().collect::<std::collections::HashSet<_>>().len();
    if a.len().abs_diff(b.len()) > MAX_SHIFT || a.len().min(b.len()) < MIN_OVERLAP {
        return false;
    }
    if distinct(a) < MIN_DISTINCT || distinct(b) < MIN_DISTINCT {
        return false;
    }
    let shifts = 0..=MAX_SHIFT;
    shifts.clone().any(|shift| lines_up(&a[shift.min(a.len())..], b))
        || shifts.skip(1).any(|shift| lines_up(a, &b[shift.min(b.len())..]))
}

fn lines_up(a: &[u32], b: &[u32]) -> bool {
    if a.len().min(b.len()) < MIN_OVERLAP {
        return false;
    }
    let differing: Vec<u32> = a.iter().zip(b).map(|(x, y)| (x ^ y).count_ones()).collect();
    LIMITS.iter().all(|(items, limit)| {
        differing
            .windows(*items)
            .all(|window| f64::from(window.iter().sum::<u32>()) <= limit * (*items as f64) * 32.0)
    })
}
