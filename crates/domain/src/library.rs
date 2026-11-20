use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::audio::format_from_path;
use crate::cache::IndexCache;
use crate::error::{assert_supported_platform, DomainError};
use crate::fs::{self, FileInfo};
use crate::library_fields::{
    apply_library_field_edits, merge_library_fields, preserve_user_library_edits,
    LibraryFieldDraft, LibraryFields,
};
use crate::muse_system::{ensure_muse_system, list_works, read_work, write_work};
use crate::rooms::{resolve_path, resolve_settings, room_for_path};
use crate::types::{
    AppSettings, IndexProgress, IndexSyncMode, IndexSyncReport, ProbeResult, ResolvedSettings,
    Room, TrackRecord, WorkRecord,
};

pub struct Library {
    pub settings: ResolvedSettings,
    pub cache: IndexCache,
}

pub fn open_resolved(settings: &AppSettings) -> Result<Library, DomainError> {
    assert_supported_platform()?;
    if settings
        .vault_path
        .as_deref()
        .map(str::trim)
        .is_none_or(|value| value.is_empty())
    {
        return Err(DomainError::VaultNotChosen);
    }
    let resolved = resolve_settings(settings)?;
    fs::mkdirp(&resolved.vault_path)?;
    fs::mkdirp(&resolved.inbox_path)?;
    fs::mkdirp(&resolved.collection_path)?;
    fs::mkdirp(&resolved.cold_storage_path)?;
    fs::mkdirp(&resolved.duplicates_path)?;
    ensure_muse_system(&resolved)?;
    let cache = IndexCache::open(&resolved.cache_path)?;
    Ok(Library {
        settings: resolved,
        cache,
    })
}

/// Open a vault path the way the TypeScript app does: create room dirs and
/// `.muse/works` if missing, open `cache.sqlite` read-write (creating it),
/// migrate the schema, and index on-disk audio when the cache is empty or new.
pub fn open_vault(path: impl AsRef<Path>) -> Result<Library, DomainError> {
    let vault_path = resolve_path(path);
    let library = open_resolved(&AppSettings {
        vault_path: Some(vault_path.to_string_lossy().into_owned()),
        ..AppSettings::default()
    })?;
    if library.cache.all()?.is_empty() {
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )?;
    }
    Ok(library)
}

pub trait ProbeEngine {
    fn probe(&self, path: &Path) -> ProbeResult;
    fn same_work(&self, left: &ProbeResult, right: &ProbeResult) -> bool;
    fn compare(
        &self,
        left: &ProbeResult,
        right: &ProbeResult,
    ) -> crate::identity_policy::WorkComparison {
        let similarity = muse_identity::similarity(&left.fingerprint, &right.fingerprint);
        crate::identity_policy::WorkComparison {
            same: self.same_work(left, right),
            similarity,
        }
    }
}

pub struct NativeProbe;

impl ProbeEngine for NativeProbe {
    fn probe(&self, path: &Path) -> ProbeResult {
        let Some(path) = path.to_str() else {
            return ProbeResult {
                playable: false,
                unplayable_reason: Some("path is not valid UTF-8".into()),
                pcm_sha256: None,
                fingerprint: Vec::new(),
                identity_hint: String::new(),
                format: format_from_path(path),
                codec: String::new(),
                sample_rate: 0,
                channels: 0,
                bits_per_sample: 0,
                duration_secs: 0.0,
                tags: crate::types::AudioTags::default(),
            };
        };
        muse_identity::probe(path).into()
    }

    fn same_work(&self, left: &ProbeResult, right: &ProbeResult) -> bool {
        same_work(left, right)
    }
}

pub fn same_work(left: &ProbeResult, right: &ProbeResult) -> bool {
    if !left.playable || !right.playable {
        return false;
    }
    if let (Some(a), Some(b)) = (&left.pcm_sha256, &right.pcm_sha256) {
        if a == b {
            return true;
        }
    }
    muse_identity::similarity(&left.fingerprint, &right.fingerprint)
        >= muse_identity::SAME_WORK_THRESHOLD
}

pub struct SyncIndexOptions<'a> {
    pub force: bool,
    /// Re-read `.muse/` YAML for unchanged files. Default true, matching TS.
    pub refresh_works: bool,
    pub roots: Option<Vec<PathBuf>>,
    pub on_progress: Option<&'a mut dyn FnMut(IndexProgress)>,
    pub probe: Option<&'a dyn ProbeEngine>,
    pub abort: Option<&'a crate::job::JobToken>,
}

impl Default for SyncIndexOptions<'_> {
    fn default() -> Self {
        Self {
            force: false,
            refresh_works: true,
            roots: None,
            on_progress: None,
            probe: None,
            abort: None,
        }
    }
}

pub struct IndexSyncResult {
    pub report: IndexSyncReport,
    pub tracks: Vec<TrackRecord>,
}

fn scan_roots(settings: &ResolvedSettings) -> Vec<PathBuf> {
    let mut roots = vec![
        settings.inbox_path.clone(),
        settings.collection_path.clone(),
        settings.cold_storage_path.clone(),
    ];
    if let Some(dj) = &settings.dj_library_path {
        roots.push(dj.clone());
    }
    roots
}

fn signatures_match(track: &TrackRecord, info: &FileInfo) -> bool {
    track.size == info.size && (track.mtime_ms - info.mtime_ms).abs() < 0.5
}

pub(crate) fn as_probe(track: &TrackRecord) -> ProbeResult {
    ProbeResult {
        playable: track.playable,
        unplayable_reason: track.unplayable_reason.clone(),
        pcm_sha256: track.pcm_sha256.clone(),
        fingerprint: track.fingerprint.clone(),
        identity_hint: track.identity.clone(),
        format: track.format.clone(),
        codec: track.codec.clone(),
        sample_rate: track.sample_rate,
        channels: track.channels,
        bits_per_sample: track.bits_per_sample,
        duration_secs: track.duration_secs,
        tags: crate::types::AudioTags {
            title: track.title.clone(),
            artist: track.artist.clone(),
            album_artist: track.album_artist.clone(),
            album: track.album.clone(),
            date: track.date.clone(),
            track_number: track.track_number.clone(),
            genres: track.genres.clone(),
            remixer: track.remixer.clone(),
            label: track.label.clone(),
            bpm: track.bpm.map(|value| value.to_string()),
            key: track.musical_key.clone(),
            has_cover: track.has_cover,
        },
    }
}

fn works_as_known(works: &[WorkRecord]) -> Vec<(String, ProbeResult)> {
    works
        .iter()
        .filter(|work| !work.fingerprint.is_empty() || work.pcm_sha256.is_some())
        .map(|work| {
            (
                work.identity.clone(),
                ProbeResult {
                    playable: true,
                    unplayable_reason: None,
                    pcm_sha256: work.pcm_sha256.clone(),
                    fingerprint: work.fingerprint.clone(),
                    identity_hint: work.identity.clone(),
                    format: String::new(),
                    codec: String::new(),
                    sample_rate: 0,
                    channels: 0,
                    bits_per_sample: 0,
                    duration_secs: 0.0,
                    tags: crate::types::AudioTags::default(),
                },
            )
        })
        .collect()
}

fn cache_as_known(tracks: &[TrackRecord]) -> Vec<(String, ProbeResult)> {
    tracks
        .iter()
        .filter(|track| {
            track.playable && (!track.fingerprint.is_empty() || track.pcm_sha256.is_some())
        })
        .map(|track| (track.identity.clone(), as_probe(track)))
        .collect()
}

fn match_work(
    incoming: &ProbeResult,
    known: &[(String, ProbeResult)],
    probe: &dyn ProbeEngine,
) -> Option<String> {
    for (identity, existing) in known {
        if probe.same_work(incoming, existing) {
            return Some(identity.clone());
        }
    }
    if incoming.identity_hint.is_empty() {
        incoming.pcm_sha256.clone()
    } else {
        Some(incoming.identity_hint.clone())
    }
}

pub(crate) fn to_track(
    path: &Path,
    identity: &str,
    probe: &ProbeResult,
    room: Room,
    processed: bool,
    keeper: bool,
    work: &WorkRecord,
    info: &FileInfo,
    existing: Option<&LibraryFields>,
) -> TrackRecord {
    let fields = merge_library_fields(existing, &probe.tags);
    TrackRecord {
        identity: identity.into(),
        path: path.to_string_lossy().into(),
        format: if probe.format.is_empty() {
            format_from_path(path)
        } else {
            probe.format.clone()
        },
        room,
        processed,
        keeper,
        playable: probe.playable,
        unplayable_reason: probe.unplayable_reason.clone(),
        title: probe.tags.title.clone(),
        artist: probe.tags.artist.clone(),
        album_artist: probe.tags.album_artist.clone(),
        album: probe.tags.album.clone(),
        date: probe.tags.date.clone(),
        track_number: probe.tags.track_number.clone(),
        genres: probe.tags.genres.clone(),
        remixer: probe.tags.remixer.clone(),
        label: probe.tags.label.clone(),
        has_cover: probe.tags.has_cover,
        bpm: fields.bpm,
        musical_key: fields.musical_key,
        bpm_user_edited: fields.bpm_user_edited,
        key_user_edited: fields.key_user_edited,
        receipt: work.acquired.as_ref().and_then(|item| item.receipt.clone()),
        source: work.acquired.as_ref().map(|item| match item.kind {
            crate::types::AcquiredKind::Ytdlp => "ytdlp".into(),
            crate::types::AcquiredKind::Manual => "manual".into(),
            crate::types::AcquiredKind::Unknown => "unknown".into(),
        }),
        duration_secs: probe.duration_secs,
        sample_rate: probe.sample_rate,
        channels: probe.channels,
        bits_per_sample: probe.bits_per_sample,
        codec: probe.codec.clone(),
        fingerprint: probe.fingerprint.clone(),
        pcm_sha256: probe.pcm_sha256.clone(),
        fields: work.fields.clone(),
        mtime_ms: info.mtime_ms,
        size: info.size,
    }
}

fn upsert_probed(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &Path,
    room: Room,
    info: &FileInfo,
    known: &mut Vec<(String, ProbeResult)>,
    probe_engine: &dyn ProbeEngine,
) -> Result<TrackRecord, DomainError> {
    let probe = probe_engine.probe(path);
    let id =
        match_work(&probe, known, probe_engine).unwrap_or_else(|| path.to_string_lossy().into());
    let mut work = read_work(resolved, &id)?;
    if work.fingerprint.is_empty() && !probe.fingerprint.is_empty() {
        work.fingerprint = probe.fingerprint.clone();
        work.pcm_sha256 = probe.pcm_sha256.clone();
        work.identity = id.clone();
        write_work(resolved, &work)?;
    }
    let existing = cache
        .by_path(&path.to_string_lossy())?
        .map(|track| LibraryFields::from(&track));
    let record = to_track(
        path,
        &id,
        &probe,
        room,
        work.processed,
        room != Room::Cold,
        &work,
        info,
        existing.as_ref(),
    );
    cache.upsert(&record)?;
    if probe.playable {
        known.push((id, probe));
    }
    Ok(record)
}

fn refresh_cached_work(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    cached: &TrackRecord,
    room: Room,
) -> Result<TrackRecord, DomainError> {
    let work = read_work(resolved, &cached.identity)?;
    let next = TrackRecord {
        room,
        processed: work.processed,
        keeper: room != Room::Cold,
        fields: work.fields,
        receipt: work
            .acquired
            .as_ref()
            .and_then(|item| item.receipt.clone())
            .or_else(|| cached.receipt.clone()),
        source: work
            .acquired
            .as_ref()
            .map(|item| match item.kind {
                crate::types::AcquiredKind::Ytdlp => "ytdlp".into(),
                crate::types::AcquiredKind::Manual => "manual".into(),
                crate::types::AcquiredKind::Unknown => "unknown".into(),
            })
            .or_else(|| cached.source.clone()),
        ..cached.clone()
    };
    cache.upsert(&next)?;
    Ok(next)
}

pub fn sync_index(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    mut options: SyncIndexOptions<'_>,
) -> Result<IndexSyncResult, DomainError> {
    let force = options.force;
    let refresh_works = options.refresh_works;
    let native = NativeProbe;
    let probe_engine: &dyn ProbeEngine = options.probe.unwrap_or(&native);
    let roots = options
        .roots
        .clone()
        .unwrap_or_else(|| scan_roots(resolved));
    let scoped = options.roots.is_some();
    let files = fs::walk_audio(&roots)?;
    let on_disk: HashSet<_> = files.iter().cloned().collect();
    let previous = cache.all()?;
    let mut removed = 0;
    let mut removed_paths = HashSet::new();
    for track in &previous {
        if scoped
            && !roots
                .iter()
                .any(|root| crate::rooms::is_inside(&track.path, root))
        {
            continue;
        }
        if !on_disk.contains(&PathBuf::from(&track.path)) {
            cache.remove_path(&track.path)?;
            removed_paths.insert(track.path.clone());
            removed += 1;
        }
    }

    let remaining: Vec<_> = previous
        .into_iter()
        .filter(|track| !removed_paths.contains(&track.path))
        .collect();
    let works = list_works(resolved)?;
    let mut known = if force {
        works_as_known(&works)
    } else {
        let mut known = cache_as_known(&remaining);
        known.extend(works_as_known(&works));
        known
    };

    let mut added = 0;
    let mut updated = 0;
    let mut unchanged = 0;
    let mut probed = 0;
    let total = files.len();
    let mut done = 0;

    for path in &files {
        crate::job::check_abort(options.abort, "Rebuild")?;
        if let Some(on_progress) = options.on_progress.as_mut() {
            on_progress(IndexProgress {
                done,
                total,
                path: Some(path.display().to_string()),
            });
        }
        let Some(room) = room_for_path(resolved, path) else {
            done += 1;
            continue;
        };
        let info = fs::stat(path)?;
        let cached = cache.by_path(&path.to_string_lossy())?;
        if !force
            && cached
                .as_ref()
                .is_some_and(|track| signatures_match(track, &info))
        {
            if refresh_works {
                refresh_cached_work(resolved, cache, cached.as_ref().unwrap(), room)?;
            } else if cached.as_ref().is_some_and(|track| track.room != room) {
                let mut next = cached.unwrap();
                next.room = room;
                next.keeper = room != Room::Cold;
                cache.upsert(&next)?;
            }
            unchanged += 1;
            done += 1;
            if let Some(on_progress) = options.on_progress.as_mut() {
                on_progress(IndexProgress {
                    done,
                    total,
                    path: Some(path.display().to_string()),
                });
            }
            continue;
        }
        upsert_probed(resolved, cache, path, room, &info, &mut known, probe_engine)?;
        probed += 1;
        if cached.is_some() {
            updated += 1;
        } else {
            added += 1;
        }
        done += 1;
        if let Some(on_progress) = options.on_progress.as_mut() {
            on_progress(IndexProgress {
                done,
                total,
                path: Some(path.display().to_string()),
            });
        }
    }

    Ok(IndexSyncResult {
        report: IndexSyncReport {
            mode: if force {
                IndexSyncMode::Rebuild
            } else {
                IndexSyncMode::Incremental
            },
            added,
            updated,
            removed,
            unchanged,
            probed,
        },
        tracks: cache.all()?,
    })
}

pub fn rebuild_index<'a>(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    on_progress: Option<&'a mut dyn FnMut(IndexProgress)>,
    probe: Option<&'a dyn ProbeEngine>,
    abort: Option<&'a crate::job::JobToken>,
) -> Result<Vec<TrackRecord>, DomainError> {
    let preserved: HashMap<String, TrackRecord> = cache
        .all()?
        .into_iter()
        .map(|track| (track.path.clone(), track))
        .collect();
    let staging = IndexCache::memory()?;
    let result = sync_index(
        resolved,
        &staging,
        SyncIndexOptions {
            force: true,
            refresh_works: false,
            on_progress,
            probe,
            abort,
            ..SyncIndexOptions::default()
        },
    )?;
    cache.replace_all(
        &result
            .tracks
            .into_iter()
            .map(|track| {
                let previous = preserved.get(&track.path).map(LibraryFields::from);
                preserve_user_library_edits(track, previous.as_ref())
            })
            .collect::<Vec<_>>(),
    )?;
    cache.all()
}

pub fn refresh_inbox(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    probe: Option<&dyn ProbeEngine>,
) -> Result<IndexSyncResult, DomainError> {
    sync_index(
        resolved,
        cache,
        SyncIndexOptions {
            refresh_works: false,
            roots: Some(vec![resolved.inbox_path.clone()]),
            probe,
            ..SyncIndexOptions::default()
        },
    )
}

/// Persist BPM / key in the SQLite cache only. Never writes audio tags.
pub fn save_library_fields(
    cache: &IndexCache,
    path: &str,
    input: &LibraryFieldDraft,
) -> Result<Option<TrackRecord>, DomainError> {
    let Some(current) = cache.by_path(path)? else {
        return Ok(None);
    };
    let next = apply_library_field_edits(&current, input);
    cache.upsert(&next)?;
    Ok(Some(next))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cache::SCHEMA_VERSION;
    use crate::types::AppSettings;
    use std::fs::File;
    use std::io::Write;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, SystemTime};
    use tempfile::tempdir;

    struct CountingProbe {
        inner: NativeProbe,
        count: AtomicUsize,
    }

    impl CountingProbe {
        fn new() -> Self {
            Self {
                inner: NativeProbe,
                count: AtomicUsize::new(0),
            }
        }

        fn count(&self) -> usize {
            self.count.load(Ordering::SeqCst)
        }
    }

    impl ProbeEngine for CountingProbe {
        fn probe(&self, path: &Path) -> ProbeResult {
            self.count.fetch_add(1, Ordering::SeqCst);
            self.inner.probe(path)
        }

        fn same_work(&self, left: &ProbeResult, right: &ProbeResult) -> bool {
            self.inner.same_work(left, right)
        }
    }

    fn sine_wav(path: &Path, freq: f64) {
        let sample_rate = 44100u32;
        let seconds = 1.5;
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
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
        let mut file = File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    fn temp_library() -> (tempfile::TempDir, Library) {
        let dir = tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(dir.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        (dir, library)
    }

    #[test]
    fn opens_a_fresh_vault_without_muse_and_lists_audio() {
        let dir = tempdir().unwrap();
        let inbox = dir.path().join("inbox");
        std::fs::create_dir(&inbox).unwrap();
        sine_wav(&inbox.join("fresh.wav"), 220.0);
        assert!(!dir.path().join(".muse").exists());

        let library = open_vault(dir.path()).unwrap();
        assert!(library.settings.muse_dir.is_dir());
        assert!(library.settings.works_dir.is_dir());
        assert!(library.settings.cache_path.is_file());
        let tracks = library.cache.all().unwrap();
        assert_eq!(tracks.len(), 1);
        assert!(tracks[0].path.ends_with("fresh.wav"), "{}", tracks[0].path);
    }

    #[test]
    fn opens_an_existing_v1_cache_and_lists_its_tracks() {
        let dir = tempdir().unwrap();
        let muse = dir.path().join(".muse");
        std::fs::create_dir_all(muse.join("works")).unwrap();
        std::fs::copy(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v1-unversioned.sqlite"),
            muse.join("cache.sqlite"),
        )
        .unwrap();

        let library = open_vault(dir.path()).unwrap();
        assert_eq!(library.cache.schema_version, SCHEMA_VERSION);
        let tracks = library.cache.all().unwrap();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].title.as_deref(), Some("Night Bus"));
        assert_eq!(tracks[0].artist.as_deref(), Some("Dusk"));
        assert_eq!(tracks[0].bpm, None);
    }

    #[test]
    fn opens_an_existing_v2_cache_and_lists_its_tracks() {
        let dir = tempdir().unwrap();
        let first = open_resolved(&AppSettings {
            vault_path: Some(dir.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        sine_wav(&first.settings.inbox_path.join("cached.wav"), 180.0);
        sync_index(&first.settings, &first.cache, SyncIndexOptions::default()).unwrap();
        assert_eq!(first.cache.schema_version, SCHEMA_VERSION);
        assert_eq!(first.cache.all().unwrap().len(), 1);
        drop(first);

        let library = open_vault(dir.path()).unwrap();
        assert_eq!(library.cache.schema_version, SCHEMA_VERSION);
        let tracks = library.cache.all().unwrap();
        assert_eq!(tracks.len(), 1);
        assert!(tracks[0].path.ends_with("cached.wav"), "{}", tracks[0].path);
    }

    #[test]
    fn open_vault_error_includes_the_cache_path() {
        let dir = tempdir().unwrap();
        let vault = dir.path().join("vault");
        std::fs::create_dir(&vault).unwrap();
        std::fs::write(vault.join(".muse"), "not a directory").unwrap();
        let err = match open_vault(&vault) {
            Ok(_) => panic!("expected open_vault to fail when .muse is a file"),
            Err(error) => error,
        };
        let message = err.to_string();
        assert!(
            message.contains(".muse") && vault.join(".muse").exists(),
            "{message}"
        );
    }

    #[test]
    fn reopening_reuses_the_cache_without_redecoding() {
        let (_dir, library) = temp_library();
        sine_wav(&library.settings.inbox_path.join("one.wav"), 220.0);
        sine_wav(&library.settings.inbox_path.join("two.wav"), 330.0);
        let probe = CountingProbe::new();
        let first = sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions {
                probe: Some(&probe),
                ..SyncIndexOptions::default()
            },
        )
        .unwrap();
        assert_eq!(first.report.added, 2);
        assert_eq!(probe.count(), 2);

        let probe = CountingProbe::new();
        let mut ticks = Vec::new();
        let again = sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions {
                probe: Some(&probe),
                on_progress: Some(&mut |progress| ticks.push(progress.done)),
                ..SyncIndexOptions::default()
            },
        )
        .unwrap();
        assert_eq!(again.report.mode, IndexSyncMode::Incremental);
        assert_eq!(again.report.probed, 0);
        assert_eq!(again.report.unchanged, 2);
        assert_eq!(ticks.last().copied(), Some(2));
        assert_eq!(probe.count(), 0);
        assert_eq!(
            library
                .cache
                .for_view(Room::Inbox, Default::default())
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn only_new_changed_and_removed_files_are_processed() {
        let (_dir, library) = temp_library();
        let stable = library.settings.inbox_path.join("stable.wav");
        let changing = library.settings.inbox_path.join("changing.wav");
        let leaving = library.settings.inbox_path.join("leaving.wav");
        sine_wav(&stable, 100.0);
        sine_wav(&changing, 200.0);
        sine_wav(&leaving, 300.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();

        std::fs::remove_file(&leaving).unwrap();
        sine_wav(&changing, 201.0);
        let added = library.settings.inbox_path.join("fresh.wav");
        sine_wav(&added, 400.0);

        let probe = CountingProbe::new();
        let report = sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions {
                probe: Some(&probe),
                ..SyncIndexOptions::default()
            },
        )
        .unwrap()
        .report;
        assert_eq!(report.removed, 1);
        assert_eq!(report.added, 1);
        assert_eq!(report.updated, 1);
        assert_eq!(report.unchanged, 1);
        assert_eq!(report.probed, 2);
        assert_eq!(probe.count(), 2);
        assert!(library
            .cache
            .by_path(&leaving.to_string_lossy())
            .unwrap()
            .is_none());
        assert!(library
            .cache
            .by_path(&added.to_string_lossy())
            .unwrap()
            .is_some());
        assert_eq!(library.cache.all().unwrap().len(), 3);
    }

    #[test]
    fn mtime_only_changes_are_redecoded() {
        let (_dir, library) = temp_library();
        let path = library.settings.inbox_path.join("touched.wav");
        sine_wav(&path, 180.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();

        let later = SystemTime::now() + Duration::from_secs(5);
        filetime_set(&path, later);

        let probe = CountingProbe::new();
        let report = sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions {
                probe: Some(&probe),
                ..SyncIndexOptions::default()
            },
        )
        .unwrap()
        .report;
        assert_eq!(report.updated, 1);
        assert_eq!(report.probed, 1);
        assert_eq!(report.unchanged, 0);
        assert_eq!(probe.count(), 1);
    }

    #[test]
    fn yaml_only_work_edits_are_picked_up_without_decoding() {
        let (_dir, library) = temp_library();
        let path = library.settings.inbox_path.join("yaml.wav");
        sine_wav(&path, 160.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        let track = library
            .cache
            .by_path(&path.to_string_lossy())
            .unwrap()
            .unwrap();
        assert!(!track.processed);
        // Sine-wave fixtures often have an empty Chromaprint; identify would still
        // write `.muse/works/{identity}.yaml`. Seed that file, then hand-edit it.
        write_work(
            &library.settings,
            &WorkRecord {
                identity: track.identity.clone(),
                fingerprint: track.fingerprint.clone(),
                pcm_sha256: track.pcm_sha256.clone(),
                processed: false,
                acquired: None,
                fields: Default::default(),
            },
        )
        .unwrap();
        let yaml_path = library
            .settings
            .works_dir
            .join(format!("{}.yaml", track.identity));
        assert!(yaml_path.exists());
        let raw = std::fs::read_to_string(&yaml_path).unwrap();
        let mut work: WorkRecord = serde_yaml::from_str(&raw).unwrap();
        work.processed = true;
        work.fields.insert("energy".into(), "8".into());
        std::fs::write(&yaml_path, serde_yaml::to_string(&work).unwrap()).unwrap();

        let probe = CountingProbe::new();
        let report = sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions {
                probe: Some(&probe),
                ..SyncIndexOptions::default()
            },
        )
        .unwrap()
        .report;
        assert_eq!(report.probed, 0);
        assert_eq!(report.unchanged, 1);
        assert_eq!(probe.count(), 0);
        let refreshed = library
            .cache
            .by_path(&path.to_string_lossy())
            .unwrap()
            .unwrap();
        assert!(refreshed.processed);
        assert_eq!(
            refreshed.fields.get("energy").map(String::as_str),
            Some("8")
        );
    }

    #[test]
    fn explicit_rebuild_redecodes_every_file() {
        let (_dir, library) = temp_library();
        sine_wav(&library.settings.inbox_path.join("a.wav"), 90.0);
        sine_wav(&library.settings.inbox_path.join("b.wav"), 91.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();

        let probe = CountingProbe::new();
        let rebuilt =
            rebuild_index(&library.settings, &library.cache, None, Some(&probe), None).unwrap();
        assert_eq!(rebuilt.len(), 2);
        assert_eq!(probe.count(), 2);
    }

    #[test]
    fn user_edited_bpm_and_key_survive_reprobe_and_rebuild() {
        let (_dir, library) = temp_library();
        let path = library.settings.inbox_path.join("edit.wav");
        sine_wav(&path, 220.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        let edited = save_library_fields(
            &library.cache,
            &path.to_string_lossy(),
            &LibraryFieldDraft {
                bpm: Some(Some("99".into())),
                key: Some(Some("5A".into())),
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(edited.bpm, Some(99.0));
        assert_eq!(edited.musical_key.as_deref(), Some("5A"));
        assert!(edited.bpm_user_edited);

        let later = SystemTime::now() + Duration::from_secs(5);
        filetime_set(&path, later);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        let after_sync = library
            .cache
            .by_path(&path.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(after_sync.bpm, Some(99.0));
        assert_eq!(after_sync.musical_key.as_deref(), Some("5A"));
        assert!(after_sync.bpm_user_edited);

        rebuild_index(&library.settings, &library.cache, None, None, None).unwrap();
        let after_rebuild = library
            .cache
            .by_path(&path.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(after_rebuild.bpm, Some(99.0));
        assert_eq!(after_rebuild.musical_key.as_deref(), Some("5A"));
        assert!(after_rebuild.key_user_edited);
    }

    #[test]
    fn inbox_refresh_does_not_touch_other_rooms() {
        let (_dir, library) = temp_library();
        sine_wav(&library.settings.inbox_path.join("keep-me.wav"), 77.0);
        sine_wav(&library.settings.collection_path.join("kept.wav"), 66.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        assert_eq!(
            library
                .cache
                .for_view(Room::Collection, Default::default())
                .unwrap()
                .len(),
            1
        );

        sine_wav(&library.settings.inbox_path.join("finder-drop.wav"), 88.0);
        let report = refresh_inbox(&library.settings, &library.cache, None)
            .unwrap()
            .report;
        assert_eq!(report.added, 1);
        assert_eq!(report.removed, 0);
        assert_eq!(
            library
                .cache
                .for_view(Room::Inbox, Default::default())
                .unwrap()
                .len(),
            2
        );
        assert_eq!(
            library
                .cache
                .for_view(Room::Collection, Default::default())
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn failed_rebuild_leaves_the_previous_index() {
        let (_dir, library) = temp_library();
        sine_wav(&library.settings.inbox_path.join("kept.wav"), 64.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        let before = library.cache.all().unwrap();
        assert_eq!(before.len(), 1);

        std::fs::remove_dir_all(&library.settings.works_dir).unwrap();
        std::fs::write(&library.settings.works_dir, "not a directory").unwrap();
        let failed = rebuild_index(&library.settings, &library.cache, None, None, None);
        assert!(
            failed.is_err(),
            "rebuild should fail when .muse/works is not a directory"
        );
        assert_eq!(library.cache.all().unwrap().len(), 1);
        assert_eq!(library.cache.all().unwrap()[0].path, before[0].path);
    }

    #[test]
    fn identify_tag_process_dj_and_cold_move_files_and_update_the_cache() {
        use crate::library_actions::{
            identify_inbox, mark_processed, move_to_cold, save_metadata, set_dj_library,
        };
        use crate::types::{AudioTags, MetadataInput};

        let dir = tempfile::tempdir().unwrap();
        let dj = tempfile::tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(dir.path().to_string_lossy().into()),
            dj_library_path: Some(dj.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        sine_wav(&library.settings.inbox_path.join("dump.wav"), 220.0);
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        identify_inbox(&library.settings, &library.cache, None, None, None).unwrap();
        let inbox = library
            .cache
            .for_view(Room::Inbox, Default::default())
            .unwrap();
        assert_eq!(inbox.len(), 1);
        let tagged = save_metadata(
            &library.settings,
            &library.cache,
            &inbox[0].path,
            &MetadataInput {
                tags: AudioTags {
                    title: Some("Night Bus".into()),
                    artist: Some("Dusk".into()),
                    ..AudioTags::default()
                },
                fields: Default::default(),
                cover: None,
            },
        )
        .unwrap();
        assert!(tagged.ends_with("Dusk - Night Bus.wav"));
        assert!(tagged.exists());
        let processed =
            mark_processed(&library.settings, &library.cache, tagged.to_str().unwrap()).unwrap();
        assert!(processed.starts_with(&library.settings.collection_path));
        assert!(!tagged.exists());
        let work = crate::muse_system::read_work(
            &library.settings,
            &library
                .cache
                .by_path(&processed.to_string_lossy())
                .unwrap()
                .unwrap()
                .identity,
        )
        .unwrap();
        assert!(work.processed);

        let dj_path = set_dj_library(
            &library.settings,
            &library.cache,
            processed.to_str().unwrap(),
            true,
        )
        .unwrap();
        assert!(dj_path.starts_with(dj.path()));
        assert!(!processed.exists());
        let back = set_dj_library(
            &library.settings,
            &library.cache,
            dj_path.to_str().unwrap(),
            false,
        )
        .unwrap();
        assert!(back.starts_with(&library.settings.collection_path));
        assert!(!dj_path.exists());

        let cold = move_to_cold(&library.settings, &library.cache, back.to_str().unwrap()).unwrap();
        assert!(cold.starts_with(&library.settings.cold_storage_path));
        assert!(!back.exists());
        assert_eq!(
            library
                .cache
                .by_path(&cold.to_string_lossy())
                .unwrap()
                .unwrap()
                .room,
            Room::Cold
        );
    }

    #[test]
    fn same_format_duplicate_goes_to_duplicates_and_failure_leaves_source() {
        use crate::library_actions::{identify_path, IdentifyPathOptions};
        use crate::relocate::relocate_file;
        use crate::types::{AudioTags, MetadataInput};

        let (_dir, library) = temp_library();
        let original = library.settings.inbox_path.join("keeper.wav");
        sine_wav(&original, 110.0);
        identify_path(
            &library.settings,
            &library.cache,
            &original,
            IdentifyPathOptions::default(),
        )
        .unwrap();
        crate::library_actions::save_metadata(
            &library.settings,
            &library.cache,
            library
                .cache
                .for_view(Room::Inbox, Default::default())
                .unwrap()[0]
                .path
                .as_str(),
            &MetadataInput {
                tags: AudioTags {
                    title: Some("Keep".into()),
                    artist: Some("A".into()),
                    has_cover: true,
                    ..AudioTags::default()
                },
                fields: Default::default(),
                cover: None,
            },
        )
        .unwrap();
        crate::library_actions::mark_processed(
            &library.settings,
            &library.cache,
            library
                .cache
                .for_view(Room::Inbox, Default::default())
                .unwrap()[0]
                .path
                .as_str(),
        )
        .unwrap();

        let same = library.settings.inbox_path.join("copy.wav");
        sine_wav(&same, 110.0);
        let rejected = crate::library_actions::identify_path(
            &library.settings,
            &library.cache,
            &same,
            IdentifyPathOptions::default(),
        )
        .unwrap();
        match rejected {
            crate::library_actions::IdentifyResult::RejectedSameFormat { stored_at, .. } => {
                assert!(stored_at.starts_with(&library.settings.duplicates_path));
                assert!(stored_at.exists());
                assert!(!same.exists());
            }
            other => panic!("{other:?}"),
        }

        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("src.wav");
        let to = dir.path().join("dst.wav");
        std::fs::write(&from, "bytes").unwrap();
        std::fs::write(&to, "keep").unwrap();
        assert!(relocate_file(&from, &to).is_err());
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "bytes");
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "keep");
    }

    #[test]
    fn trash_moves_to_os_trash_and_restore_puts_it_back() {
        use crate::library_actions::{delete_unplayable, restore_from_trash};

        let data_home = tempfile::tempdir().unwrap();
        let previous = std::env::var_os("XDG_DATA_HOME");
        std::env::set_var("XDG_DATA_HOME", data_home.path());
        let vault = tempfile::tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(vault.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        let file = library.settings.inbox_path.join("broken.wav");
        std::fs::write(&file, "not audio").unwrap();
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )
        .unwrap();
        let declined = delete_unplayable(
            &library.settings,
            &library.cache,
            file.to_str().unwrap(),
            false,
        )
        .unwrap();
        assert!(!declined.trashed);
        assert!(file.exists());
        let trashed = delete_unplayable(
            &library.settings,
            &library.cache,
            file.to_str().unwrap(),
            true,
        )
        .unwrap();
        assert!(trashed.trashed);
        assert!(!file.exists());
        let dest = PathBuf::from(trashed.trashed_path.as_ref().unwrap());
        assert!(dest.exists());
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "not audio");
        assert!(library
            .cache
            .by_path(file.to_str().unwrap())
            .unwrap()
            .is_none());

        let restored = restore_from_trash(
            &library.settings,
            &library.cache,
            file.to_str().unwrap(),
            dest.to_str().unwrap(),
        )
        .unwrap();
        assert!(restored.restored);
        assert!(Path::new(&restored.path).exists());
        assert_eq!(
            std::fs::read_to_string(&restored.path).unwrap(),
            "not audio"
        );
        match previous {
            Some(value) => std::env::set_var("XDG_DATA_HOME", value),
            None => std::env::remove_var("XDG_DATA_HOME"),
        }
    }

    #[test]
    fn tag_write_back_does_not_write_bpm_or_key() {
        use crate::library_actions::{identify_path, save_metadata, IdentifyPathOptions};
        use crate::library_fields::LibraryFieldDraft;
        use crate::types::{AudioTags, MetadataInput};

        let (_dir, library) = temp_library();
        let path = library.settings.inbox_path.join("tagged.wav");
        sine_wav(&path, 440.0);
        identify_path(
            &library.settings,
            &library.cache,
            &path,
            IdentifyPathOptions::default(),
        )
        .unwrap();
        let current = library
            .cache
            .for_view(Room::Inbox, Default::default())
            .unwrap()[0]
            .path
            .clone();
        save_library_fields(
            &library.cache,
            &current,
            &LibraryFieldDraft {
                bpm: Some(Some("128".into())),
                key: Some(Some("8A".into())),
            },
        )
        .unwrap();
        let dest = save_metadata(
            &library.settings,
            &library.cache,
            &current,
            &MetadataInput {
                tags: AudioTags {
                    title: Some("Night Bus".into()),
                    artist: Some("Dusk".into()),
                    ..AudioTags::default()
                },
                fields: Default::default(),
                cover: None,
            },
        )
        .unwrap();
        let tags = muse_identity::read_tags(dest.to_str().unwrap()).unwrap();
        assert_eq!(tags.title.as_deref(), Some("Night Bus"));
        assert_eq!(tags.artist.as_deref(), Some("Dusk"));
        assert!(tags.bpm.is_none(), "bpm must not be written to the file");
        assert!(tags.key.is_none(), "key must not be written to the file");
        let record = library
            .cache
            .by_path(dest.to_str().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(record.bpm, Some(128.0));
        assert!(record.bpm_user_edited);
    }

    fn filetime_set(path: &Path, time: SystemTime) {
        let file = File::options().write(true).open(path).unwrap();
        file.set_modified(time).unwrap();
    }
}
