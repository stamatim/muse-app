//! Full-file peak extraction. Decode once, fold to a fixed bucket count, cache on disk.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::decode::StreamingDecoder;
use crate::PlayerError;

pub const FILE_PEAK_BUCKETS: usize = 256;
const HOP_FRAMES: usize = 1024;
const CACHE_MAGIC: &[u8; 4] = b"MPEK";
const CACHE_VERSION: u16 = 1;

#[derive(Debug, Clone, PartialEq)]
pub struct FilePeaks {
    pub buckets: Vec<f32>,
    pub duration_secs: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PeakView {
    pub path: Option<String>,
    pub buckets: Option<Vec<f32>>,
    pub error: Option<String>,
    pub loading: bool,
}

pub fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for &byte in bytes {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

pub fn cache_key(path: &str, mtime_ms: u128, size: u64) -> String {
    let mut hash = fnv1a64(path.as_bytes());
    hash ^= fnv1a64(&mtime_ms.to_le_bytes());
    hash = hash.wrapping_mul(0x100000001b3);
    hash ^= fnv1a64(&size.to_le_bytes());
    hash = hash.wrapping_mul(0x100000001b3);
    format!("{hash:016x}-{mtime_ms}-{size}")
}

pub fn file_cache_key(path: &str) -> Result<String, PlayerError> {
    let meta = fs::metadata(path).map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    let mtime_ms = meta
        .modified()
        .unwrap_or(SystemTime::UNIX_EPOCH)
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    Ok(cache_key(path, mtime_ms, meta.len()))
}

pub fn peaks_cache_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("MUSE_PEAKS_CACHE") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    if cfg!(target_os = "macos") {
        home.join("Library/Caches/Muse/peaks")
    } else if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
        PathBuf::from(xdg).join("muse/peaks")
    } else {
        home.join(".cache/muse/peaks")
    }
}

pub fn cache_file(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{key}.peaks"))
}

pub fn fold_peaks(coarse: &[f32], buckets: usize) -> Vec<f32> {
    if buckets == 0 {
        return Vec::new();
    }
    if coarse.is_empty() {
        return vec![0.0; buckets];
    }
    let mut out = vec![0.0; buckets];
    for (bucket, slot) in out.iter_mut().enumerate() {
        let start = bucket * coarse.len() / buckets;
        let end = ((bucket + 1) * coarse.len() / buckets)
            .max(start + 1)
            .min(coarse.len());
        let mut peak = 0.0f32;
        for value in &coarse[start..end] {
            peak = peak.max(value.abs());
        }
        *slot = peak.min(1.0);
    }
    out
}

fn hop_peak(interleaved: &[f32], channels: usize) -> f32 {
    if interleaved.is_empty() {
        return 0.0;
    }
    let channels = channels.max(1);
    let mut peak = 0.0f32;
    for frame in interleaved.chunks(channels) {
        let mut frame_peak = 0.0f32;
        for sample in frame {
            frame_peak = frame_peak.max(sample.abs());
        }
        peak = peak.max(frame_peak);
    }
    peak.min(1.0)
}

pub fn extract_file_peaks(
    path: &str,
    buckets: usize,
    cancel: &AtomicBool,
) -> Result<FilePeaks, PlayerError> {
    extract_file_peaks_until(path, buckets, || cancel.load(Ordering::Relaxed))
}

pub fn extract_file_peaks_until(
    path: &str,
    buckets: usize,
    should_stop: impl Fn() -> bool,
) -> Result<FilePeaks, PlayerError> {
    if should_stop() {
        return Err(PlayerError::Cancelled);
    }
    let mut decoder = StreamingDecoder::open(path)?;
    let mut coarse = Vec::new();
    loop {
        if should_stop() {
            return Err(PlayerError::Cancelled);
        }
        let frames = decoder.read_frames(HOP_FRAMES)?;
        if frames.is_empty() {
            if decoder.eof {
                break;
            }
            continue;
        }
        coarse.push(hop_peak(&frames, decoder.channels as usize));
    }
    Ok(FilePeaks {
        buckets: fold_peaks(&coarse, buckets.max(1)),
        duration_secs: decoder.duration_secs(),
    })
}

pub fn write_cached_peaks(dir: &Path, key: &str, peaks: &FilePeaks) -> Result<(), PlayerError> {
    fs::create_dir_all(dir).map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    let mut bytes = Vec::with_capacity(16 + peaks.buckets.len() * 4);
    bytes.extend_from_slice(CACHE_MAGIC);
    bytes.extend_from_slice(&CACHE_VERSION.to_le_bytes());
    bytes.extend_from_slice(&(peaks.buckets.len() as u16).to_le_bytes());
    bytes.extend_from_slice(&peaks.duration_secs.to_le_bytes());
    for value in &peaks.buckets {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    let dest = cache_file(dir, key);
    let tmp = dest.with_extension("peaks.tmp");
    let mut file = File::create(&tmp).map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    file.write_all(&bytes)
        .map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    file.sync_all()
        .map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    fs::rename(tmp, dest).map_err(|err| PlayerError::Unplayable(err.to_string()))?;
    Ok(())
}

pub fn read_cached_peaks(dir: &Path, key: &str) -> Option<FilePeaks> {
    let mut file = File::open(cache_file(dir, key)).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    if bytes.len() < 16 || &bytes[0..4] != CACHE_MAGIC {
        return None;
    }
    let version = u16::from_le_bytes(bytes[4..6].try_into().ok()?);
    if version != CACHE_VERSION {
        return None;
    }
    let count = u16::from_le_bytes(bytes[6..8].try_into().ok()?) as usize;
    let duration_secs = f64::from_le_bytes(bytes[8..16].try_into().ok()?);
    let expected = 16 + count * 4;
    if bytes.len() != expected {
        return None;
    }
    let mut buckets = Vec::with_capacity(count);
    for i in 0..count {
        let start = 16 + i * 4;
        buckets.push(f32::from_le_bytes(bytes[start..start + 4].try_into().ok()?));
    }
    Some(FilePeaks {
        buckets,
        duration_secs,
    })
}

struct PeakState {
    path: Option<String>,
    buckets: Option<Vec<f32>>,
    error: Option<String>,
    loading: bool,
}

struct PeakShared {
    cancel: AtomicBool,
    gen: AtomicU64,
    state: Mutex<PeakState>,
    cache_dir: PathBuf,
}

pub struct PeakExtractor {
    shared: Arc<PeakShared>,
}

impl PeakExtractor {
    pub fn new() -> Self {
        Self::with_cache_dir(peaks_cache_dir())
    }

    pub fn with_cache_dir(cache_dir: PathBuf) -> Self {
        Self {
            shared: Arc::new(PeakShared {
                cancel: AtomicBool::new(false),
                gen: AtomicU64::new(0),
                state: Mutex::new(PeakState {
                    path: None,
                    buckets: None,
                    error: None,
                    loading: false,
                }),
                cache_dir,
            }),
        }
    }

    pub fn request(&self, path: String) {
        {
            let state = self.shared.state.lock().unwrap();
            if state.path.as_deref() == Some(path.as_str())
                && (state.buckets.is_some() || state.loading || state.error.is_some())
            {
                return;
            }
        }
        if let Ok(key) = file_cache_key(&path) {
            if let Some(cached) = read_cached_peaks(&self.shared.cache_dir, &key) {
                let mut state = self.shared.state.lock().unwrap();
                *state = PeakState {
                    path: Some(path),
                    buckets: Some(cached.buckets),
                    error: None,
                    loading: false,
                };
                return;
            }
        }

        self.shared.cancel.store(true, Ordering::Release);
        let gen = self.shared.gen.fetch_add(1, Ordering::AcqRel) + 1;
        self.shared.cancel.store(false, Ordering::Release);
        {
            let mut state = self.shared.state.lock().unwrap();
            *state = PeakState {
                path: Some(path.clone()),
                buckets: None,
                error: None,
                loading: true,
            };
        }

        let shared = Arc::clone(&self.shared);
        let _ = thread::Builder::new()
            .name("muse-peaks".into())
            .spawn(move || {
                let result = extract_file_peaks_until(&path, FILE_PEAK_BUCKETS, || {
                    shared.gen.load(Ordering::Relaxed) != gen
                        || shared.cancel.load(Ordering::Relaxed)
                });
                if shared.gen.load(Ordering::Relaxed) != gen {
                    return;
                }
                match result {
                    Ok(peaks) => {
                        if let Ok(key) = file_cache_key(&path) {
                            let _ = write_cached_peaks(&shared.cache_dir, &key, &peaks);
                        }
                        if shared.gen.load(Ordering::Relaxed) != gen {
                            return;
                        }
                        let mut state = shared.state.lock().unwrap();
                        state.buckets = Some(peaks.buckets);
                        state.error = None;
                        state.loading = false;
                    }
                    Err(PlayerError::Cancelled) => {}
                    Err(err) => {
                        let mut state = shared.state.lock().unwrap();
                        if shared.gen.load(Ordering::Relaxed) != gen {
                            return;
                        }
                        state.error = Some(err.to_string());
                        state.loading = false;
                    }
                }
            });
    }

    pub fn cancel(&self) {
        self.shared.cancel.store(true, Ordering::Release);
        self.shared.gen.fetch_add(1, Ordering::AcqRel);
        let mut state = self.shared.state.lock().unwrap();
        state.loading = false;
    }

    pub fn peek(&self) -> PeakView {
        let state = self.shared.state.lock().unwrap();
        PeakView {
            path: state.path.clone(),
            buckets: state.buckets.clone(),
            error: state.error.clone(),
            loading: state.loading,
        }
    }
}

impl Default for PeakExtractor {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::AtomicBool;
    use tempfile::tempdir;

    fn sine_wav(path: &Path, freq: f64, seconds: f64, sample_rate: u32, amplitude: f32) {
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
            let amp = (sample * amplitude as f64 * 32767.0).round() as i16;
            data.extend_from_slice(&amp.to_le_bytes());
        }
        write_wav(path, sample_rate, &data);
    }

    fn silence_wav(path: &Path, seconds: f64, sample_rate: u32) {
        let n = (sample_rate as f64 * seconds) as usize;
        write_wav(path, sample_rate, &vec![0u8; n * 2]);
    }

    fn write_wav(path: &Path, sample_rate: u32, data: &[u8]) {
        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        let chunk_size = (36 + data.len()) as u32;
        header[4..8].copy_from_slice(&chunk_size.to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&1u16.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        let byte_rate = sample_rate * 2;
        header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
        header[32..34].copy_from_slice(&2u16.to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
        let mut file = File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(data).unwrap();
    }

    #[test]
    fn fold_peaks_takes_the_max_in_each_bucket() {
        let folded = fold_peaks(&[0.1, 0.8, 0.2, 0.4], 2);
        assert_eq!(folded, vec![0.8, 0.4]);
        assert_eq!(fold_peaks(&[], 4), vec![0.0, 0.0, 0.0, 0.0]);
        assert_eq!(fold_peaks(&[0.5], 4).len(), 4);
        assert!(fold_peaks(&[0.5], 4).iter().all(|value| *value == 0.5));
        assert!(fold_peaks(&[] as &[f32], 0).is_empty());
    }

    #[test]
    fn silence_extracts_as_zero_buckets() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("quiet.wav");
        silence_wav(&path, 0.2, 8000);
        let peaks = extract_file_peaks(path.to_str().unwrap(), 16, &AtomicBool::new(false)).unwrap();
        assert_eq!(peaks.buckets.len(), 16);
        assert!(peaks.buckets.iter().all(|value| *value == 0.0));
    }

    #[test]
    fn short_file_still_fills_the_bucket_count() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("blip.wav");
        sine_wav(&path, 440.0, 0.02, 8000, 0.8);
        let peaks = extract_file_peaks(path.to_str().unwrap(), 32, &AtomicBool::new(false)).unwrap();
        assert_eq!(peaks.buckets.len(), 32);
        assert!(peaks.buckets.iter().any(|value| *value > 0.2));
    }

    #[test]
    fn cache_key_changes_with_path_mtime_and_size() {
        let a = cache_key("/a.wav", 10, 100);
        let b = cache_key("/a.wav", 10, 100);
        assert_eq!(a, b);
        assert_ne!(a, cache_key("/b.wav", 10, 100));
        assert_ne!(a, cache_key("/a.wav", 11, 100));
        assert_ne!(a, cache_key("/a.wav", 10, 101));
        assert!(a.contains("-10-100"));
    }

    #[test]
    fn cache_round_trip_survives_the_disk_format() {
        let dir = tempdir().unwrap();
        let peaks = FilePeaks {
            buckets: vec![0.0, 0.25, 1.0, 0.5],
            duration_secs: 12.5,
        };
        write_cached_peaks(dir.path(), "abc-1-2", &peaks).unwrap();
        assert_eq!(read_cached_peaks(dir.path(), "abc-1-2"), Some(peaks));
        assert_eq!(read_cached_peaks(dir.path(), "missing"), None);
    }

    #[test]
    fn extractor_reads_cache_and_skips_unplayable_files() {
        let dir = tempdir().unwrap();
        let cache = dir.path().join("cache");
        let path = dir.path().join("tone.wav");
        sine_wav(&path, 220.0, 0.15, 8000, 0.6);
        let extractor = PeakExtractor::with_cache_dir(cache.clone());
        extractor.request(path.to_str().unwrap().to_string());
        let mut view = extractor.peek();
        for _ in 0..80 {
            if view.buckets.is_some() || view.error.is_some() {
                break;
            }
            thread::sleep(std::time::Duration::from_millis(10));
            view = extractor.peek();
        }
        assert!(view.buckets.as_ref().map(|b| b.len()) == Some(FILE_PEAK_BUCKETS));
        assert!(view.buckets.unwrap().iter().any(|value| *value > 0.15));

        let again = PeakExtractor::with_cache_dir(cache);
        again.request(path.to_str().unwrap().to_string());
        let cached = again.peek();
        assert!(!cached.loading);
        assert_eq!(cached.buckets.as_ref().map(|b| b.len()), Some(FILE_PEAK_BUCKETS));

        let bad = dir.path().join("nope.wav");
        std::fs::write(&bad, b"not audio").unwrap();
        extractor.request(bad.to_str().unwrap().to_string());
        let mut failed = extractor.peek();
        for _ in 0..40 {
            if failed.error.is_some() {
                break;
            }
            thread::sleep(std::time::Duration::from_millis(10));
            failed = extractor.peek();
        }
        assert!(failed.error.is_some());
        assert!(failed.buckets.is_none());
    }
}
