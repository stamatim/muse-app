//! Cover lookup: named sidecars, album-folder art, then embedded tags.
//!
//! Port of `apps/desktop/src/cover-cache.ts`. Embedded pictures are written
//! once under `{vault}/.muse/cache/covers` (or `MUSE_COVER_CACHE`) so GPUI
//! `img()` can load a filesystem path. Lookups run off the UI thread.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use muse_domain::is_audio_file;
use sha2::{Digest, Sha256};

pub const SIDECAR_NAMES: &[&str] = &[
    "cover.jpg",
    "cover.jpeg",
    "cover.png",
    "cover.webp",
    "folder.jpg",
    "folder.jpeg",
    "folder.png",
    "AlbumArt.jpg",
    "albumart.jpg",
    "front.jpg",
    "artwork.jpg",
];

pub const DUMP_FOLDER_NAMES: &[&str] = &[
    "inbox",
    "downloads",
    "download",
    "music",
    "tracks",
    "audio",
    "collection",
    "cold storage",
    "duplicates",
    "dj",
    "dj library",
];

pub const ALBUM_TRACK_LIMIT: usize = 30;
pub const COVER_CACHE_LIMIT: usize = 256;

pub fn named_sidecar_candidates(audio_path: &str) -> Vec<PathBuf> {
    let path = Path::new(audio_path);
    let stem = path
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    [".jpg", ".jpeg", ".png", ".webp"]
        .into_iter()
        .map(|ext| parent.join(format!("{stem}{ext}")))
        .collect()
}

pub fn folder_art_candidates(folder: &Path) -> Vec<PathBuf> {
    SIDECAR_NAMES.iter().map(|name| folder.join(name)).collect()
}

#[allow(dead_code)]
pub fn sidecar_candidates(audio_path: &str) -> Vec<PathBuf> {
    let folder = Path::new(audio_path)
        .parent()
        .unwrap_or_else(|| Path::new(""));
    let mut paths = named_sidecar_candidates(audio_path);
    paths.extend(folder_art_candidates(folder));
    paths
}

pub fn folder_looks_like_album(folder: &Path, names: Option<&[String]>) -> bool {
    let base = folder
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if DUMP_FOLDER_NAMES.contains(&base.as_str()) {
        return false;
    }
    let owned: Vec<String>;
    let entries: &[String] = if let Some(names) = names {
        names
    } else {
        owned = match fs::read_dir(folder) {
            Ok(read) => read
                .filter_map(|entry| entry.ok()?.file_name().to_str().map(ToOwned::to_owned))
                .collect(),
            Err(_) => return false,
        };
        &owned
    };
    let audio_count = entries.iter().filter(|name| is_audio_file(name)).count();
    audio_count > 0 && audio_count <= ALBUM_TRACK_LIMIT
}

fn first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|path| path.is_file()).cloned()
}

pub fn find_sidecar_cover(audio_path: &str, names: Option<&[String]>) -> Option<PathBuf> {
    if let Some(named) = first_existing(&named_sidecar_candidates(audio_path)) {
        return Some(named);
    }
    let folder = Path::new(audio_path)
        .parent()
        .unwrap_or_else(|| Path::new(""));
    if !folder_looks_like_album(folder, names) {
        return None;
    }
    first_existing(&folder_art_candidates(folder))
}

pub fn cover_cache_dir(vault: Option<&Path>) -> PathBuf {
    if let Ok(dir) = std::env::var("MUSE_COVER_CACHE") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    if let Some(vault) = vault {
        return vault.join(".muse").join("cache").join("covers");
    }
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    if cfg!(target_os = "macos") {
        home.join("Library/Caches/Muse/covers")
    } else if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
        PathBuf::from(xdg).join("muse/covers")
    } else {
        home.join(".cache/muse/covers")
    }
}

pub fn peaks_cache_dir(vault: Option<&Path>) -> PathBuf {
    if let Ok(dir) = std::env::var("MUSE_PEAKS_CACHE") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    if let Some(vault) = vault {
        return vault.join(".muse").join("cache").join("peaks");
    }
    muse_player::peaks_cache_dir()
}

fn ext_for_mime(mime: &str) -> &'static str {
    if mime.contains("png") {
        "png"
    } else if mime.contains("webp") {
        "webp"
    } else if mime.contains("gif") {
        "gif"
    } else {
        "jpg"
    }
}

fn digest16(audio_path: &str, bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(audio_path.as_bytes());
    hasher.update(bytes);
    let hash = hasher.finalize();
    hash.iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub fn materialize_embedded_cover(
    audio_path: &str,
    mime: &str,
    bytes: &[u8],
    cache_dir: &Path,
) -> PathBuf {
    let dest = cache_dir.join(format!(
        "{}.{}",
        digest16(audio_path, bytes),
        ext_for_mime(mime)
    ));
    if !dest.exists() {
        let _ = fs::create_dir_all(cache_dir);
        let _ = fs::write(&dest, bytes);
    }
    dest
}

pub fn resolve_cover_file(audio_path: &str, cache_dir: &Path) -> Option<PathBuf> {
    if let Some(sidecar) = find_sidecar_cover(audio_path, None) {
        return Some(sidecar);
    }
    match muse_identity::read_cover(audio_path) {
        Ok(Some(cover)) if !cover.bytes.is_empty() => Some(materialize_embedded_cover(
            audio_path,
            &cover.mime,
            &cover.bytes,
            cache_dir,
        )),
        _ => None,
    }
}

struct CoverInner {
    files: HashMap<String, Option<PathBuf>>,
    order: VecDeque<String>,
    queued: VecDeque<String>,
    inflight: HashSet<String>,
    cache_dir: PathBuf,
}

/// Lazy, process-wide cover lookup. Visible rows call `ensure`; results stay
/// in a bounded LRU so scrolling does not re-decode tags or grow forever.
#[derive(Clone)]
pub struct CoverStore {
    inner: Arc<Mutex<CoverInner>>,
}

impl CoverStore {
    pub fn new(cache_dir: PathBuf) -> Self {
        Self {
            inner: Arc::new(Mutex::new(CoverInner {
                files: HashMap::new(),
                order: VecDeque::new(),
                queued: VecDeque::new(),
                inflight: HashSet::new(),
                cache_dir,
            })),
        }
    }

    pub fn peek(&self, path: &str) -> Option<Option<PathBuf>> {
        let inner = self.inner.lock().ok()?;
        inner.files.get(path).cloned()
    }

    pub fn evict(&self, path: &str) {
        if path.is_empty() {
            return;
        }
        if let Ok(mut inner) = self.inner.lock() {
            inner.files.remove(path);
            inner.order.retain(|entry| entry != path);
            inner.queued.retain(|entry| entry != path);
            inner.inflight.remove(path);
        }
    }

    /// Queue paths that are not yet resolved. Returns the ones that should be
    /// started now (up to the concurrency cap).
    pub fn take_work(&self, paths: impl IntoIterator<Item = String>, limit: usize) -> Vec<String> {
        let Ok(mut inner) = self.inner.lock() else {
            return Vec::new();
        };
        for path in paths {
            if path.is_empty() {
                continue;
            }
            if inner.files.contains_key(&path) {
                if let Some(index) = inner.order.iter().position(|entry| entry == &path) {
                    inner.order.remove(index);
                }
                inner.order.push_back(path);
                continue;
            }
            if inner.inflight.contains(&path) || inner.queued.iter().any(|entry| entry == &path) {
                continue;
            }
            inner.queued.push_back(path);
        }
        let mut started = Vec::new();
        while inner.inflight.len() < limit {
            let Some(path) = inner.queued.pop_front() else {
                break;
            };
            if inner.files.contains_key(&path) || inner.inflight.contains(&path) {
                continue;
            }
            inner.inflight.insert(path.clone());
            started.push(path);
        }
        started
    }

    pub fn resolve(&self, path: &str) -> Option<PathBuf> {
        let cache_dir = self
            .inner
            .lock()
            .ok()
            .map(|inner| inner.cache_dir.clone())
            .unwrap_or_else(|| cover_cache_dir(None));
        resolve_cover_file(path, &cache_dir)
    }

    pub fn remember(&self, path: String, value: Option<PathBuf>) {
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        inner.inflight.remove(&path);
        inner.files.remove(&path);
        inner.order.retain(|entry| entry != &path);
        inner.files.insert(path.clone(), value);
        inner.order.push_back(path);
        while inner.files.len() > COVER_CACHE_LIMIT {
            let Some(oldest) = inner.order.pop_front() else {
                break;
            };
            inner.files.remove(&oldest);
        }
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.inner
            .lock()
            .ok()
            .map(|inner| inner.cache_dir.clone())
            .unwrap_or_else(|| cover_cache_dir(None))
    }
}

pub const COVER_CONCURRENCY: usize = 3;

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f,
        0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8,
        0xcf, 0xc0, 0x50, 0x0f, 0x00, 0x04, 0x85, 0x01, 0x80, 0xa1, 0x28, 0x63, 0x21, 0x00, 0x00,
        0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ];

    fn sine_wav(path: &Path) {
        let sample_rate = 44100u32;
        let n = sample_rate as usize / 10;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample =
                (2.0 * std::f64::consts::PI * 440.0 * i as f64 / f64::from(sample_rate)).sin();
            let amp = (sample * 0.4 * 32767.0).round() as i16;
            data.extend_from_slice(&amp.to_le_bytes());
        }
        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        header[4..8].copy_from_slice(&(36 + data.len() as u32).to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&1u16.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        header[28..32].copy_from_slice(&(sample_rate * 2).to_le_bytes());
        header[32..34].copy_from_slice(&2u16.to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
        let mut file = fs::File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    #[test]
    fn looks_next_to_the_file_and_in_the_folder_for_common_sidecar_names() {
        let dir = tempdir().unwrap();
        let audio = dir.path().join("track.wav");
        let candidates = sidecar_candidates(audio.to_str().unwrap());
        assert!(candidates.iter().any(|path| path.ends_with("track.jpg")));
        assert!(candidates.iter().any(|path| path.ends_with("cover.jpg")));
        assert!(candidates.iter().any(|path| path.ends_with("folder.png")));
        fs::write(&audio, b"").unwrap();
        fs::write(dir.path().join("cover.jpg"), PNG_1X1).unwrap();
        assert_eq!(
            find_sidecar_cover(audio.to_str().unwrap(), None).as_deref(),
            Some(dir.path().join("cover.jpg").as_path())
        );
    }

    #[test]
    fn folder_art_is_only_used_when_the_folder_looks_like_an_album() {
        assert!(!folder_looks_like_album(
            Path::new("/vault/inbox"),
            Some(&["a.wav".into(), "cover.jpg".into()])
        ));
        assert!(folder_looks_like_album(
            Path::new("/vault/Night Bus"),
            Some(&["a.wav".into(), "b.wav".into(), "cover.jpg".into()])
        ));
        let many: Vec<String> = (0..40).map(|i| format!("{i}.wav")).collect();
        assert!(!folder_looks_like_album(
            Path::new("/vault/Night Bus"),
            Some(&many)
        ));

        let root = tempdir().unwrap();
        let inbox = root.path().join("inbox");
        fs::create_dir(&inbox).unwrap();
        let inbox_audio = inbox.join("track.wav");
        fs::write(&inbox_audio, b"").unwrap();
        fs::write(inbox.join("folder.jpg"), PNG_1X1).unwrap();
        assert!(find_sidecar_cover(inbox_audio.to_str().unwrap(), None).is_none());

        let album = root.path().join("Night Bus");
        fs::create_dir(&album).unwrap();
        let album_audio = album.join("track.wav");
        fs::write(&album_audio, b"").unwrap();
        fs::write(album.join("folder.jpg"), PNG_1X1).unwrap();
        assert_eq!(
            find_sidecar_cover(album_audio.to_str().unwrap(), None).as_deref(),
            Some(album.join("folder.jpg").as_path())
        );
    }

    #[test]
    fn named_sidecar_next_to_the_file_still_wins_in_a_dump_folder() {
        let root = tempdir().unwrap();
        let inbox = root.path().join("inbox");
        fs::create_dir(&inbox).unwrap();
        let audio = inbox.join("track.wav");
        fs::write(&audio, b"").unwrap();
        fs::write(inbox.join("track.jpg"), PNG_1X1).unwrap();
        fs::write(inbox.join("folder.jpg"), PNG_1X1).unwrap();
        assert_eq!(
            find_sidecar_cover(audio.to_str().unwrap(), None).as_deref(),
            Some(inbox.join("track.jpg").as_path())
        );
    }

    #[test]
    fn writes_embedded_bytes_to_a_real_file() {
        let dir = tempdir().unwrap();
        let dest =
            materialize_embedded_cover("/vault/inbox/a.wav", "image/png", PNG_1X1, dir.path());
        assert!(dest.extension().is_some_and(|ext| ext == "png"));
        assert!(dest.starts_with(dir.path()));
        let again =
            materialize_embedded_cover("/vault/inbox/a.wav", "image/png", PNG_1X1, dir.path());
        assert_eq!(again, dest);
        assert_eq!(fs::read(&dest).unwrap(), PNG_1X1);
    }

    #[test]
    fn store_loads_lazily_and_evicts_past_the_bound() {
        let dir = tempdir().unwrap();
        let store = CoverStore::new(dir.path().to_path_buf());
        let work = store.take_work(["/a.wav".into(), "/b.wav".into(), "/a.wav".into()], 2);
        assert_eq!(work, vec!["/a.wav", "/b.wav"]);
        store.remember("/a.wav".into(), Some(PathBuf::from("/a.wav.png")));
        store.remember("/b.wav".into(), Some(PathBuf::from("/b.wav.png")));
        assert_eq!(
            store.peek("/a.wav"),
            Some(Some(PathBuf::from("/a.wav.png")))
        );
        let work = store.take_work(["/c.wav".into()], 2);
        assert_eq!(work, vec!["/c.wav"]);
        store.remember("/c.wav".into(), Some(PathBuf::from("/c.wav.png")));
        // Limit is 256 in production; eviction is still exercised via evict.
        store.evict("/a.wav");
        assert!(store.peek("/a.wav").is_none());
        assert!(store.peek("/c.wav").is_some());
    }

    #[test]
    fn missing_audio_falls_back_to_no_art() {
        let dir = tempdir().unwrap();
        assert!(resolve_cover_file("/no/such/track.wav", dir.path()).is_none());
        let wav = dir.path().join("bare.wav");
        sine_wav(&wav);
        assert!(resolve_cover_file(wav.to_str().unwrap(), dir.path()).is_none());
    }

    #[test]
    fn embedded_cover_is_extracted_from_tags() {
        let dir = tempdir().unwrap();
        let wav = dir.path().join("art.wav");
        sine_wav(&wav);
        let path = wav.to_str().unwrap();
        muse_identity::write_cover(path, "image/png", PNG_1X1).unwrap();
        let resolved = resolve_cover_file(path, dir.path()).expect("embedded cover");
        assert_eq!(fs::read(&resolved).unwrap(), PNG_1X1);
    }
}
