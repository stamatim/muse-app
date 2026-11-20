use std::path::{Path, PathBuf};

use crate::cache::IndexCache;
use crate::error::DomainError;
use crate::filename::{format_filename, unique_destination};
use crate::fs;
use crate::identity_policy::{classify_comparison, decide_identity, IdentityDecision, MatchClass};
use crate::ingest::{
    attach_downloaded_cover, download_to_inbox, find_ffmpeg, format_ingest_status,
    relocate_sidecar, surviving_ingest_path, CoverAttachResult,
};
use crate::job::{check_abort, JobToken};
use crate::library::{as_probe, to_track, NativeProbe, ProbeEngine};
use crate::library_fields::LibraryFields;
use crate::muse_system::{read_work, write_work};
use crate::near_miss::{
    decide_near_miss, read_near_misses, should_report_near_miss, upsert_near_miss,
    write_near_misses, NearMissDecision, NearMissRecord,
};
use crate::relocate::relocate_file;
use crate::rooms::{destination_directory, parent_dir, room_for_path};
use crate::trash::trash_file;
use crate::types::{
    Acquired, AcquiredKind, IdentityReport, IndexProgress, MetadataInput, NearMissMatch,
    ProbeResult, ProbeSnapshot, ResolvedSettings, Room, TrackRecord, WorkRecord,
};

#[derive(Default)]
pub struct IdentifyPathOptions<'a> {
    pub treat_as_same: Option<String>,
    pub abort: Option<&'a JobToken>,
    pub probe: Option<&'a dyn ProbeEngine>,
    pub acquired: Option<Acquired>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum IdentifyResult {
    Missing {
        path: String,
    },
    Unplayable {
        path: String,
    },
    RejectedSameFormat {
        dropped: String,
        kept: String,
        stored_at: PathBuf,
        reason: Option<String>,
    },
    Demoted {
        keeper: String,
        loser: String,
        reason: Option<String>,
    },
    NearMiss {
        path: String,
        identity: String,
        candidate: String,
        similarity: f64,
        reason: String,
    },
    Identified {
        path: String,
        identity: String,
    },
}

impl IdentifyResult {
    pub fn surviving_path(&self) -> Option<&str> {
        match self {
            Self::Identified { path, .. }
            | Self::NearMiss { path, .. }
            | Self::Unplayable { path }
            | Self::Missing { path } => Some(path),
            Self::Demoted { keeper, .. } => Some(keeper),
            Self::RejectedSameFormat { kept, .. } => Some(kept),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashUnplayableResult {
    pub trashed: bool,
    pub path: String,
    pub trashed_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RestoreTrashResult {
    pub path: String,
    pub restored: bool,
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("untitled")
        .to_string()
}

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_string()
}

fn move_into_room(
    resolved: &ResolvedSettings,
    path: &Path,
    room: Room,
    tags: &crate::types::AudioTags,
) -> Result<PathBuf, DomainError> {
    let directory = destination_directory(resolved, room)?;
    fs::mkdirp(&directory)?;
    let filename = format_filename(
        &resolved.filename_pattern,
        tags.artist.as_deref(),
        tags.title.as_deref(),
        &extension(path),
    )
    .unwrap_or_else(|| file_name(path));
    let dest = unique_destination(&directory, &filename, path);
    if dest != path {
        relocate_file(path, &dest)?;
    }
    Ok(dest)
}

fn move_into_duplicates(resolved: &ResolvedSettings, path: &Path) -> Result<PathBuf, DomainError> {
    fs::mkdirp(&resolved.duplicates_path)?;
    let dest = unique_destination(&resolved.duplicates_path, &file_name(path), path);
    if dest != path {
        relocate_file(path, &dest)?;
    }
    Ok(dest)
}

fn restat(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &Path,
    identity: &str,
    probe: &ProbeResult,
    room: Room,
    processed: bool,
    keeper: bool,
    work: &WorkRecord,
    existing: Option<&TrackRecord>,
) -> Result<TrackRecord, DomainError> {
    let info = fs::stat(path)?;
    let fields = existing.map(LibraryFields::from);
    let record = to_track(
        path,
        identity,
        probe,
        room,
        processed,
        keeper,
        work,
        &info,
        fields.as_ref(),
    );
    cache.upsert(&record)?;
    let _ = resolved;
    Ok(record)
}

pub fn format_identify_summary(report: &IdentityReport, inbox_remaining: usize) -> String {
    let core = format!(
        "Identified {}, {} duplicates, {inbox_remaining} left",
        report.identified.len(),
        report.rejected_same_format.len()
    );
    let mut extra = Vec::new();
    if !report.unplayable.is_empty() {
        extra.push(format!("{} unplayable", report.unplayable.len()));
    }
    if !report.demoted_to_cold.is_empty() {
        extra.push(format!("{} cold", report.demoted_to_cold.len()));
    }
    if !report.near_misses.is_empty() {
        extra.push(format!("{} to review", report.near_misses.len()));
    }
    if extra.is_empty() {
        core
    } else {
        format!("{core} · {}", extra.join(" · "))
    }
}

pub fn format_identify_status(report: &IdentityReport, inbox_remaining: usize) -> String {
    let summary = format_identify_summary(report, inbox_remaining);
    match report.notes.first() {
        Some(first) => format!("{summary} · {first}"),
        None => summary,
    }
}

pub fn identify_path(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: impl AsRef<Path>,
    options: IdentifyPathOptions<'_>,
) -> Result<IdentifyResult, DomainError> {
    check_abort(options.abort, "Identify")?;
    let native = NativeProbe;
    let probe_engine: &dyn ProbeEngine = options.probe.unwrap_or(&native);
    let path = path.as_ref();
    let path_str = path.to_string_lossy().into_owned();
    if !fs::exists(path) {
        cache.remove_path(&path_str)?;
        return Ok(IdentifyResult::Missing { path: path_str });
    }
    let probe = probe_engine.probe(path);
    let cached_row = cache.by_path(&path_str)?;
    let snapshot = ProbeSnapshot::from_probe(&path_str, &probe);
    let others = cache
        .all()?
        .into_iter()
        .filter(|track| track.path != path_str && track.playable);
    let mut existing: Option<TrackRecord> = None;
    let mut near_miss: Option<(TrackRecord, f64)> = None;
    if let Some(treat) = &options.treat_as_same {
        existing = cache.by_path(treat)?;
    } else {
        for track in others {
            let comparison = probe_engine.compare(&probe, &as_probe(&track));
            match classify_comparison(comparison) {
                MatchClass::Same => {
                    existing = Some(track);
                    break;
                }
                MatchClass::NearMiss => {
                    if near_miss
                        .as_ref()
                        .is_none_or(|(_, similarity)| comparison.similarity > *similarity)
                    {
                        near_miss = Some((track, comparison.similarity));
                    }
                }
                MatchClass::Different => {}
            }
        }
    }
    let existing_snapshot = existing.as_ref().map(ProbeSnapshot::from_track);
    let decision = decide_identity(&snapshot, existing_snapshot.as_ref());
    let info = fs::stat(path)?;
    let id = existing
        .as_ref()
        .map(|track| track.identity.clone())
        .or_else(|| {
            if probe.identity_hint.is_empty() {
                probe.pcm_sha256.clone()
            } else {
                Some(probe.identity_hint.clone())
            }
        })
        .unwrap_or_else(|| path_str.clone());
    let mut work = read_work(resolved, &id)?;
    work.identity = id.clone();
    if !probe.fingerprint.is_empty() {
        work.fingerprint = probe.fingerprint.clone();
    }
    if probe.pcm_sha256.is_some() {
        work.pcm_sha256 = probe.pcm_sha256.clone();
    }
    if options.acquired.is_some() {
        work.acquired = options.acquired.clone();
    }
    write_work(resolved, &work)?;

    match decision {
        IdentityDecision::Unplayable => {
            let room = room_for_path(resolved, path).unwrap_or(Room::Inbox);
            restat(
                resolved,
                cache,
                path,
                &id,
                &probe,
                room,
                work.processed,
                false,
                &work,
                cached_row.as_ref(),
            )?;
            return Ok(IdentifyResult::Unplayable { path: path_str });
        }
        IdentityDecision::RejectSameFormat {
            keep_path,
            drop_path,
            reason,
            ..
        } => {
            let drop = PathBuf::from(&drop_path);
            let stored_at = move_into_duplicates(resolved, &drop)?;
            cache.remove_path(&drop_path)?;
            let keep_path = if keep_path == drop_path {
                path_str.clone()
            } else {
                keep_path
            };
            let keep_existing = if keep_path == path_str {
                cached_row.clone()
            } else {
                cache.by_path(&keep_path)?
            };
            let keep_probe = if keep_path == path_str {
                probe.clone()
            } else {
                probe_engine.probe(Path::new(&keep_path))
            };
            let keep_room = room_for_path(resolved, &keep_path).unwrap_or(Room::Inbox);
            restat(
                resolved,
                cache,
                Path::new(&keep_path),
                &id,
                &keep_probe,
                keep_room,
                work.processed,
                true,
                &work,
                keep_existing.as_ref(),
            )?;
            return Ok(IdentifyResult::RejectedSameFormat {
                dropped: drop_path,
                kept: keep_path,
                stored_at,
                reason: Some(reason),
            });
        }
        IdentityDecision::DemoteLoser {
            keeper_path,
            loser_path,
            reason,
            ..
        } => {
            let loser = PathBuf::from(&loser_path);
            let loser_track = cache.by_path(&loser_path)?;
            let loser_tags = if loser_path == path_str {
                probe.tags.clone()
            } else {
                loser_track
                    .as_ref()
                    .map(|track| as_probe(track).tags)
                    .unwrap_or_else(|| probe.tags.clone())
            };
            let cold_path = move_into_room(resolved, &loser, Room::Cold, &loser_tags)?;
            cache.remove_path(&loser_path)?;
            let loser_probe = if loser_path == path_str {
                probe.clone()
            } else {
                probe_engine.probe(&cold_path)
            };
            restat(
                resolved,
                cache,
                &cold_path,
                &id,
                &loser_probe,
                Room::Cold,
                work.processed,
                false,
                &work,
                if loser_path == path_str {
                    cached_row.as_ref()
                } else {
                    loser_track.as_ref()
                },
            )?;
            let keep_path = if keeper_path == loser_path {
                cold_path.to_string_lossy().into_owned()
            } else {
                keeper_path
            };
            if keep_path != cold_path.to_string_lossy() {
                let keep_probe = if keep_path == path_str {
                    probe.clone()
                } else {
                    probe_engine.probe(Path::new(&keep_path))
                };
                let room = room_for_path(resolved, &keep_path).unwrap_or(Room::Inbox);
                let keep_existing = if keep_path == path_str {
                    cached_row.clone()
                } else {
                    cache.by_path(&keep_path)?
                };
                restat(
                    resolved,
                    cache,
                    Path::new(&keep_path),
                    &id,
                    &keep_probe,
                    room,
                    work.processed,
                    true,
                    &work,
                    keep_existing.as_ref(),
                )?;
            }
            return Ok(IdentifyResult::Demoted {
                keeper: keep_path,
                loser: cold_path.to_string_lossy().into_owned(),
                reason: Some(reason),
            });
        }
        IdentityDecision::Accept => {}
    }

    let room = room_for_path(resolved, path).unwrap_or(Room::Inbox);
    let dest = unique_destination(
        &parent_dir(path),
        &format_filename(
            &resolved.filename_pattern,
            probe.tags.artist.as_deref(),
            probe.tags.title.as_deref(),
            &extension(path),
        )
        .unwrap_or_else(|| file_name(path)),
        path,
    );
    if dest != path {
        relocate_file(path, &dest)?;
    }
    let renamed = dest.to_string_lossy().into_owned();
    cache.remove_path(&path_str)?;
    restat(
        resolved,
        cache,
        &dest,
        &id,
        &probe,
        room_for_path(resolved, &dest).unwrap_or(room),
        work.processed,
        true,
        &work,
        cached_row.as_ref(),
    )?;
    if let Some((track, similarity)) = near_miss {
        if existing.is_none() {
            let match_ = NearMissMatch {
                path: renamed.clone(),
                candidate: track.path.clone(),
                similarity,
            };
            let store = read_near_misses(resolved)?;
            if !should_report_near_miss(&store, &match_) {
                return Ok(IdentifyResult::Identified {
                    path: renamed,
                    identity: id,
                });
            }
            return Ok(IdentifyResult::NearMiss {
                path: renamed,
                identity: id,
                candidate: track.path,
                similarity,
                reason: format!(
                    "Possible match of {} ({}%). Review before treating them as the same work.",
                    file_name(Path::new(&match_.candidate)),
                    (similarity * 100.0).round() as i64
                ),
            });
        }
    }
    let _ = info;
    Ok(IdentifyResult::Identified {
        path: renamed,
        identity: id,
    })
}

pub fn identify_inbox(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    mut on_progress: Option<&mut dyn FnMut(IndexProgress)>,
    abort: Option<&JobToken>,
    probe: Option<&dyn ProbeEngine>,
) -> Result<IdentityReport, DomainError> {
    let files = fs::walk_audio(&[resolved.inbox_path.clone()])?;
    let mut report = IdentityReport::default();
    let mut store = read_near_misses(resolved)?;
    let total = files.len();
    let mut done = 0;
    for path in files {
        check_abort(abort, "Identify")?;
        if let Some(on_progress) = on_progress.as_mut() {
            on_progress(IndexProgress {
                done,
                total,
                path: Some(path.display().to_string()),
            });
        }
        let result = identify_path(
            resolved,
            cache,
            &path,
            IdentifyPathOptions {
                abort,
                probe,
                ..IdentifyPathOptions::default()
            },
        )?;
        match &result {
            IdentifyResult::Identified { path, .. } => report.identified.push(path.clone()),
            IdentifyResult::Unplayable { path } => report.unplayable.push(path.clone()),
            IdentifyResult::RejectedSameFormat {
                dropped, reason, ..
            } => {
                report.rejected_same_format.push(dropped.clone());
                if let Some(reason) = reason {
                    report.notes.push(reason.clone());
                }
            }
            IdentifyResult::NearMiss {
                path: miss_path,
                candidate,
                similarity,
                reason,
                ..
            } => {
                report.near_misses.push(NearMissMatch {
                    path: miss_path.clone(),
                    candidate: candidate.clone(),
                    similarity: *similarity,
                });
                report.notes.push(reason.clone());
                store = upsert_near_miss(
                    &store,
                    NearMissRecord {
                        path: miss_path.clone(),
                        candidate: candidate.clone(),
                        similarity: *similarity,
                        reason: reason.clone(),
                        status: "pending".into(),
                    },
                );
            }
            IdentifyResult::Demoted { loser, reason, .. } => {
                report.demoted_to_cold.push(loser.clone());
                if let Some(reason) = reason {
                    report.notes.push(reason.clone());
                }
            }
            IdentifyResult::Missing { .. } => {}
        }
        done += 1;
        if let Some(on_progress) = on_progress.as_mut() {
            on_progress(IndexProgress {
                done,
                total,
                path: Some(path.display().to_string()),
            });
        }
    }
    write_near_misses(resolved, &store)?;
    Ok(report)
}

pub fn resolve_near_miss(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
    candidate: &str,
    decision: NearMissDecision,
) -> Result<NearMissDecision, DomainError> {
    let store = read_near_misses(resolved)?;
    if decision == NearMissDecision::Same {
        identify_path(
            resolved,
            cache,
            path,
            IdentifyPathOptions {
                treat_as_same: Some(candidate.into()),
                ..IdentifyPathOptions::default()
            },
        )?;
    }
    let match_ = NearMissMatch {
        path: path.into(),
        candidate: candidate.into(),
        similarity: 0.0,
    };
    write_near_misses(resolved, &decide_near_miss(&store, &match_, decision))?;
    Ok(decision)
}

pub fn save_metadata(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
    input: &MetadataInput,
) -> Result<PathBuf, DomainError> {
    let current = cache
        .by_path(path)?
        .ok_or_else(|| DomainError::TrackNotFound { path: path.into() })?;
    let write_tags = input.tags.for_write_back();
    muse_identity::write_tags(path, &write_tags).map_err(|cause| DomainError::IdentityFailed {
        path: path.into(),
        cause: cause.to_string(),
    })?;
    if let Some(cover) = &input.cover {
        muse_identity::write_cover(path, &cover.mime, &cover.bytes).map_err(|cause| {
            DomainError::IdentityFailed {
                path: path.into(),
                cause: cause.to_string(),
            }
        })?;
    }
    let dest = unique_destination(
        &parent_dir(path),
        &format_filename(
            &resolved.filename_pattern,
            input.tags.artist.as_deref(),
            input.tags.title.as_deref(),
            &extension(Path::new(path)),
        )
        .unwrap_or_else(|| file_name(Path::new(path))),
        Path::new(path),
    );
    if dest != Path::new(path) {
        relocate_file(path, &dest)?;
    }
    let mut work = read_work(resolved, &current.identity)?;
    work.fields = input.fields.clone();
    write_work(resolved, &work)?;
    let probe = NativeProbe.probe(&dest);
    cache.remove_path(path)?;
    restat(
        resolved,
        cache,
        &dest,
        &current.identity,
        &probe,
        room_for_path(resolved, &dest).unwrap_or(current.room),
        work.processed,
        current.keeper,
        &work,
        Some(&current),
    )?;
    Ok(dest)
}

pub fn mark_processed(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
) -> Result<PathBuf, DomainError> {
    let current = cache
        .by_path(path)?
        .ok_or_else(|| DomainError::TrackNotFound { path: path.into() })?;
    let mut work = read_work(resolved, &current.identity)?;
    work.processed = true;
    write_work(resolved, &work)?;
    let dest = move_into_room(
        resolved,
        Path::new(path),
        Room::Collection,
        &as_probe(&current).tags,
    )?;
    let probe = NativeProbe.probe(&dest);
    cache.remove_path(path)?;
    restat(
        resolved,
        cache,
        &dest,
        &current.identity,
        &probe,
        Room::Collection,
        true,
        true,
        &work,
        Some(&current),
    )?;
    Ok(dest)
}

pub fn set_dj_library(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
    on: bool,
) -> Result<PathBuf, DomainError> {
    let current = cache
        .by_path(path)?
        .ok_or_else(|| DomainError::TrackNotFound { path: path.into() })?;
    if on && resolved.dj_library_path.is_none() {
        return Err(DomainError::DjLibraryPathMissing);
    }
    if on && !current.processed {
        return Err(DomainError::NotProcessed { path: path.into() });
    }
    let room = if on { Room::Dj } else { Room::Collection };
    let dest = move_into_room(resolved, Path::new(path), room, &as_probe(&current).tags)?;
    let probe = NativeProbe.probe(&dest);
    let work = read_work(resolved, &current.identity)?;
    cache.remove_path(path)?;
    restat(
        resolved,
        cache,
        &dest,
        &current.identity,
        &probe,
        room,
        true,
        true,
        &work,
        Some(&current),
    )?;
    Ok(dest)
}

pub fn delete_unplayable(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
    confirmed: bool,
) -> Result<TrashUnplayableResult, DomainError> {
    let _current = cache
        .by_path(path)?
        .ok_or_else(|| DomainError::TrackNotFound { path: path.into() })?;
    if !confirmed {
        return Ok(TrashUnplayableResult {
            trashed: false,
            path: path.into(),
            trashed_path: None,
        });
    }
    if room_for_path(resolved, path).is_none() {
        return Err(DomainError::TrackNotFound { path: path.into() });
    }
    let trashed_path = trash_file(path)?;
    cache.remove_path(path)?;
    Ok(TrashUnplayableResult {
        trashed: true,
        path: path.into(),
        trashed_path: Some(trashed_path.to_string_lossy().into_owned()),
    })
}

pub fn relocate_to_room(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
    room: Room,
) -> Result<PathBuf, DomainError> {
    let current = cache
        .by_path(path)?
        .ok_or_else(|| DomainError::TrackNotFound { path: path.into() })?;
    if room == Room::Dj {
        if resolved.dj_library_path.is_none() {
            return Err(DomainError::DjLibraryPathMissing);
        }
        if !current.processed {
            return Err(DomainError::NotProcessed { path: path.into() });
        }
    }
    if current.room == room {
        return Ok(PathBuf::from(path));
    }
    let dest = move_into_room(resolved, Path::new(path), room, &as_probe(&current).tags)?;
    let probe = NativeProbe.probe(&dest);
    let work = read_work(resolved, &current.identity)?;
    cache.remove_path(path)?;
    restat(
        resolved,
        cache,
        &dest,
        &current.identity,
        &probe,
        room,
        current.processed || room == Room::Collection || room == Room::Dj,
        room != Room::Cold,
        &work,
        Some(&current),
    )?;
    Ok(dest)
}

pub fn move_to_cold(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    path: &str,
) -> Result<PathBuf, DomainError> {
    relocate_to_room(resolved, cache, path, Room::Cold)
}

pub fn restore_from_trash(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    original_path: &str,
    trashed_path: &str,
) -> Result<RestoreTrashResult, DomainError> {
    if !fs::exists(trashed_path) {
        return Err(DomainError::TrackNotFound {
            path: trashed_path.into(),
        });
    }
    fs::mkdirp(parent_dir(original_path))?;
    let dest = unique_destination(
        &parent_dir(original_path),
        &file_name(Path::new(original_path)),
        Path::new(trashed_path),
    );
    if dest != Path::new(trashed_path) {
        relocate_file(trashed_path, &dest)?;
    }
    let probe = NativeProbe.probe(&dest);
    let info = fs::stat(&dest)?;
    let room = room_for_path(resolved, &dest).unwrap_or(Room::Inbox);
    let id = if !probe.identity_hint.is_empty() {
        probe.identity_hint.clone()
    } else {
        probe
            .pcm_sha256
            .clone()
            .unwrap_or_else(|| dest.to_string_lossy().into_owned())
    };
    let work = read_work(resolved, &id)?;
    let _ = info;
    restat(
        resolved,
        cache,
        &dest,
        &id,
        &probe,
        room,
        work.processed,
        room != Room::Cold,
        &work,
        None,
    )?;
    Ok(RestoreTrashResult {
        path: dest.to_string_lossy().into_owned(),
        restored: true,
    })
}

pub fn ingest_url(
    resolved: &ResolvedSettings,
    cache: &IndexCache,
    url: &str,
    abort: Option<&JobToken>,
) -> Result<(IdentifyResult, CoverAttachResult), DomainError> {
    check_abort(abort, "Download")?;
    let downloaded = download_to_inbox(url, &resolved.inbox_path, abort)?;
    let ffmpeg = find_ffmpeg();
    let cover = attach_downloaded_cover(
        &downloaded.path,
        ffmpeg.as_deref(),
        Some(&|path, mime, bytes| {
            muse_identity::write_cover(&path.to_string_lossy(), mime, bytes).map_err(|cause| {
                DomainError::IdentityFailed {
                    path: path.display().to_string(),
                    cause: cause.to_string(),
                }
            })
        }),
    );
    let result = identify_path(
        resolved,
        cache,
        &downloaded.path,
        IdentifyPathOptions {
            acquired: Some(Acquired {
                kind: AcquiredKind::Ytdlp,
                receipt: Some(downloaded.receipt.clone()).filter(|value| !value.is_empty()),
                url: Some(downloaded.url.clone()),
            }),
            abort,
            ..IdentifyPathOptions::default()
        },
    )?;
    let surviving = surviving_ingest_path(result.surviving_path(), None, None, &downloaded.path);
    relocate_sidecar(&downloaded.path, &surviving);
    let _ = format_ingest_status(Some(&cover.note));
    Ok((result, cover))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::open_resolved;
    use crate::muse_system::read_work;
    use crate::types::{AppSettings, AudioTags, TrackQuery};
    use std::fs;
    use std::io::Write;
    use std::path::Path;

    fn sine_wav(path: &Path, freq: f64) {
        let sample_rate = 44100u32;
        let n = (sample_rate as f64 * 0.4) as usize;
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
        let mut file = fs::File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    fn open_vault_pair() -> (
        tempfile::TempDir,
        tempfile::TempDir,
        crate::library::Library,
    ) {
        let vault = tempfile::tempdir().unwrap();
        let dj = tempfile::tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(vault.path().to_string_lossy().into()),
            dj_library_path: Some(dj.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        (vault, dj, library)
    }

    fn dump_and_identify(library: &crate::library::Library, name: &str, freq: f64) -> String {
        let path = library.settings.inbox_path.join(name);
        sine_wav(&path, freq);
        let result = identify_path(
            &library.settings,
            &library.cache,
            &path,
            IdentifyPathOptions::default(),
        )
        .unwrap();
        result.surviving_path().unwrap().to_string()
    }

    fn tag_night_bus(library: &crate::library::Library, path: &str) -> PathBuf {
        save_metadata(
            &library.settings,
            &library.cache,
            path,
            &MetadataInput {
                tags: AudioTags {
                    title: Some("Night Bus".into()),
                    artist: Some("Dusk".into()),
                    album_artist: Some("Dusk".into()),
                    album: Some("Demos".into()),
                    date: Some("2026".into()),
                    track_number: Some("1".into()),
                    genres: Some("minimal, techno".into()),
                    remixer: Some("A Friend".into()),
                    label: Some("Workshop".into()),
                    bpm: Some("128".into()),
                    key: Some("8A".into()),
                    has_cover: false,
                },
                fields: [("energy".into(), "7".into())].into_iter().collect(),
                cover: None,
            },
        )
        .unwrap()
    }

    #[test]
    fn for_write_back_drops_bpm_and_key() {
        let tags = AudioTags {
            title: Some("Night Bus".into()),
            artist: Some("Dusk".into()),
            bpm: Some("128".into()),
            key: Some("8A".into()),
            ..AudioTags::default()
        };
        let written = tags.for_write_back();
        assert_eq!(written.title.as_deref(), Some("Night Bus"));
        assert_eq!(written.artist.as_deref(), Some("Dusk"));
        assert_eq!(written.bpm, None);
        assert_eq!(written.key, None);
    }

    #[test]
    fn identify_tag_process_dj_cold_and_trash_update_files_and_db() {
        let (vault, dj, library) = open_vault_pair();
        let inbox = dump_and_identify(&library, "soundcloud-dump.wav", 220.0);
        let tagged = tag_night_bus(&library, &inbox);
        assert!(tagged.ends_with("Dusk - Night Bus.wav"));
        assert!(tagged.exists());
        let file_tags = muse_identity::read_tags(&tagged.to_string_lossy()).unwrap();
        assert_eq!(file_tags.title.as_deref(), Some("Night Bus"));
        assert_eq!(file_tags.artist.as_deref(), Some("Dusk"));
        assert!(
            file_tags.bpm.is_none(),
            "BPM must stay off the file: {:?}",
            file_tags.bpm
        );
        assert!(
            file_tags.key.is_none(),
            "key must stay off the file: {:?}",
            file_tags.key
        );

        let processed =
            mark_processed(&library.settings, &library.cache, &tagged.to_string_lossy()).unwrap();
        assert!(processed.starts_with(&library.settings.collection_path));
        assert!(!tagged.exists());
        let processed_row = library
            .cache
            .by_path(&processed.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(processed_row.room, Room::Collection);
        assert!(processed_row.processed);
        assert_eq!(
            processed_row.fields.get("energy").map(String::as_str),
            Some("7")
        );
        let work = read_work(&library.settings, &processed_row.identity).unwrap();
        assert!(work.processed);
        assert_eq!(work.fields.get("energy").map(String::as_str), Some("7"));

        let dj_path = set_dj_library(
            &library.settings,
            &library.cache,
            &processed.to_string_lossy(),
            true,
        )
        .unwrap();
        assert!(dj_path.starts_with(dj.path()));
        assert!(!processed.exists());
        assert!(dj_path.exists());
        let dj_row = library
            .cache
            .by_path(&dj_path.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(dj_row.room, Room::Dj);
        assert_eq!(
            library
                .cache
                .for_view(Room::Collection, TrackQuery::default())
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            library
                .cache
                .for_view(Room::Dj, TrackQuery::default())
                .unwrap()
                .len(),
            1
        );

        let back = set_dj_library(
            &library.settings,
            &library.cache,
            &dj_path.to_string_lossy(),
            false,
        )
        .unwrap();
        assert!(back.starts_with(&library.settings.collection_path));
        assert!(!dj_path.exists());
        assert!(back.exists());

        let cold =
            move_to_cold(&library.settings, &library.cache, &back.to_string_lossy()).unwrap();
        assert!(cold.starts_with(&library.settings.cold_storage_path));
        assert!(!back.exists());
        let cold_row = library
            .cache
            .by_path(&cold.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(cold_row.room, Room::Cold);
        assert!(!cold_row.keeper);

        let data_home = tempfile::tempdir().unwrap();
        let previous = std::env::var_os("XDG_DATA_HOME");
        std::env::set_var("XDG_DATA_HOME", data_home.path());
        let bytes = fs::read(&cold).unwrap();
        let trashed = delete_unplayable(
            &library.settings,
            &library.cache,
            &cold.to_string_lossy(),
            true,
        )
        .unwrap();
        match previous {
            Some(value) => std::env::set_var("XDG_DATA_HOME", value),
            None => std::env::remove_var("XDG_DATA_HOME"),
        }
        assert!(trashed.trashed);
        assert!(!cold.exists());
        let trashed_path = PathBuf::from(trashed.trashed_path.unwrap());
        assert!(trashed_path.exists());
        assert_eq!(fs::read(&trashed_path).unwrap(), bytes);
        assert!(library
            .cache
            .by_path(&cold.to_string_lossy())
            .unwrap()
            .is_none());

        let restored = restore_from_trash(
            &library.settings,
            &library.cache,
            &cold.to_string_lossy(),
            &trashed_path.to_string_lossy(),
        )
        .unwrap();
        assert!(restored.restored);
        assert!(Path::new(&restored.path).exists());
        let restored_row = library.cache.by_path(&restored.path).unwrap().unwrap();
        assert_eq!(restored_row.room, Room::Cold);
        let _ = vault;
    }

    #[test]
    fn process_collision_picks_a_free_name_and_does_not_overwrite() {
        let (_vault, _dj, library) = open_vault_pair();
        let inbox = dump_and_identify(&library, "dump.wav", 196.0);
        let tagged = tag_night_bus(&library, &inbox);
        let occupied = library
            .settings
            .collection_path
            .join("Dusk - Night Bus.wav");
        fs::create_dir_all(&library.settings.collection_path).unwrap();
        fs::write(&occupied, b"keep-me").unwrap();

        let dest =
            mark_processed(&library.settings, &library.cache, &tagged.to_string_lossy()).unwrap();
        assert_eq!(
            dest.file_name().and_then(|name| name.to_str()),
            Some("Dusk - Night Bus (2).wav")
        );
        assert!(dest.exists());
        assert_eq!(fs::read(&occupied).unwrap(), b"keep-me");
        assert!(!tagged.exists());
        let row = library
            .cache
            .by_path(&dest.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(row.room, Room::Collection);
        assert!(row.processed);
    }

    #[test]
    fn failed_process_leaves_the_inbox_source_intact() {
        let vault = tempfile::tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(vault.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        let inbox = dump_and_identify(&library, "stuck.wav", 180.0);
        let tagged = tag_night_bus(&library, &inbox);
        fs::remove_dir_all(&library.settings.collection_path).unwrap();
        fs::write(&library.settings.collection_path, b"file").unwrap();
        let err = mark_processed(&library.settings, &library.cache, &tagged.to_string_lossy())
            .unwrap_err();
        assert!(
            err.to_string().contains("mkdir")
                || err.to_string().contains("collection")
                || err.to_string().contains("Not a directory"),
            "{err}"
        );
        assert!(
            tagged.exists(),
            "source must remain when the collection path cannot be created"
        );
        assert!(library
            .cache
            .by_path(&tagged.to_string_lossy())
            .unwrap()
            .is_some());
    }

    #[test]
    fn dj_on_without_a_library_path_leaves_the_source() {
        let vault = tempfile::tempdir().unwrap();
        let library = open_resolved(&AppSettings {
            vault_path: Some(vault.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        let inbox = dump_and_identify(&library, "no-dj.wav", 150.0);
        let tagged = tag_night_bus(&library, &inbox);
        let processed =
            mark_processed(&library.settings, &library.cache, &tagged.to_string_lossy()).unwrap();
        let err = set_dj_library(
            &library.settings,
            &library.cache,
            &processed.to_string_lossy(),
            true,
        )
        .unwrap_err();
        assert!(matches!(err, DomainError::DjLibraryPathMissing));
        assert!(processed.exists());
        assert_eq!(
            library
                .cache
                .by_path(&processed.to_string_lossy())
                .unwrap()
                .unwrap()
                .room,
            Room::Collection
        );
    }

    #[test]
    fn dj_on_refuses_unprocessed_tracks() {
        let (_vault, _dj, library) = open_vault_pair();
        let inbox = dump_and_identify(&library, "raw.wav", 142.0);
        let err = set_dj_library(&library.settings, &library.cache, &inbox, true).unwrap_err();
        assert!(matches!(err, DomainError::NotProcessed { .. }));
        assert!(Path::new(&inbox).exists());
        assert_eq!(
            library.cache.by_path(&inbox).unwrap().unwrap().room,
            Room::Inbox
        );
    }

    #[test]
    fn declined_trash_leaves_the_file_and_row() {
        let (_vault, _dj, library) = open_vault_pair();
        let inbox = dump_and_identify(&library, "keep.wav", 90.0);
        let result = delete_unplayable(&library.settings, &library.cache, &inbox, false).unwrap();
        assert!(!result.trashed);
        assert!(Path::new(&inbox).exists());
        assert!(library.cache.by_path(&inbox).unwrap().is_some());
    }

    #[test]
    fn same_format_duplicate_is_moved_to_duplicates_not_overwritten() {
        let (_vault, _dj, library) = open_vault_pair();
        let keeper = dump_and_identify(&library, "keeper.wav", 110.0);
        let tagged = tag_night_bus(&library, &keeper);
        let processed =
            mark_processed(&library.settings, &library.cache, &tagged.to_string_lossy()).unwrap();
        let bytes = fs::read(&processed).unwrap();
        let copy = library.settings.inbox_path.join("copy.wav");
        fs::copy(&processed, &copy).unwrap();
        let rejected = identify_path(
            &library.settings,
            &library.cache,
            &copy,
            IdentifyPathOptions::default(),
        )
        .unwrap();
        match rejected {
            IdentifyResult::RejectedSameFormat { stored_at, .. } => {
                assert!(stored_at.starts_with(&library.settings.duplicates_path));
                assert!(stored_at.exists());
                assert!(!copy.exists());
                assert!(processed.exists());
                assert_eq!(fs::read(&processed).unwrap(), bytes);
                assert!(library
                    .cache
                    .by_path(&stored_at.to_string_lossy())
                    .unwrap()
                    .is_none());
            }
            other => panic!("expected same-format reject, got {other:?}"),
        }
    }
}
