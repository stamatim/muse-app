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
