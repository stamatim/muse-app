//! Identify / ingest / process / DJ / cold / trash / tag write-back.
//!
//! File work runs on a background thread with a `JobToken` so playback stays
//! live. Toasts match gpuix `library-app.tsx` (`summarizeBulk`, undo, cancel).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use gpui_kit::{AppContext as _, Context, Window};
use muse_domain::{
    delete_unplayable, format_cancelled, format_identify_status, format_ingest_status,
    identify_inbox, identify_path, ingest_url, mark_processed, move_to_cold, pending_near_misses,
    read_near_misses, relocate_to_room, resolve_near_miss, resolve_settings, restore_from_trash,
    save_metadata, set_dj_library, AudioTags, CoverInput, DomainError, IdentifyPathOptions,
    IdentifyResult, JobToken, MetadataInput, NearMissDecision, NearMissRecord, Room, TrackRecord,
};

use crate::host::cover_mime;
use crate::library::LibraryApp;
use crate::queue::{advance_queue, drop_queue_path, retarget_queue};
use crate::toasts::Toast;
use crate::track_actions::{
    bulk_failure_detail, file_stem_name, ingest_url_looks_valid, recover_status, summarize_bulk,
    TrackActionId,
};
use crate::tracks::track_title;

#[derive(Clone, Debug)]
pub(crate) enum PendingUndo {
    Trash { items: Vec<TrashUndo> },
    Relocate { items: Vec<RelocateUndo> },
}

#[derive(Clone, Debug)]
pub(crate) struct TrashUndo {
    pub original: String,
    pub trashed: String,
}

#[derive(Clone, Debug)]
pub(crate) struct RelocateUndo {
    pub path: String,
    pub room: Room,
}

struct BulkOutcome {
    ok: usize,
    fail: usize,
    first_failure: Option<String>,
    relocated: Vec<RelocateUndo>,
    trashed: Vec<TrashUndo>,
    last_dest: Option<String>,
}

impl BulkOutcome {
    fn toast(self, verb: &str, undoable: bool) -> (Toast, Option<PendingUndo>) {
        let title = summarize_bulk(verb, self.ok, self.fail);
        let mut toast = if self.fail > 0 {
            Toast::error(title)
        } else {
            Toast::success(title)
        };
        if let Some(detail) = self.first_failure {
            toast = toast.detail(detail);
        }
        let undo = if undoable && !self.relocated.is_empty() {
            Some(PendingUndo::Relocate {
                items: self.relocated,
            })
        } else if undoable && !self.trashed.is_empty() {
            Some(PendingUndo::Trash {
                items: self.trashed,
            })
        } else {
            None
        };
        if undo.is_some() {
            toast = toast.with_undo();
        }
        (toast, undo)
    }
}

enum JobResult {
    Identify {
        status: String,
    },
    Ingest {
        status: String,
        dest: Option<String>,
        from: Option<String>,
    },
    Bulk {
        verb: String,
        undoable: bool,
        switch_collection: bool,
        outcome: BulkOutcome,
        path_map: Vec<(String, String)>,
    },
    Trash {
        outcome: BulkOutcome,
        lost_current: bool,
        next_queue_drops: Vec<String>,
    },
    Tags {
        from: String,
        dest: PathBuf,
    },
    NearMiss,
    Undo {
        title: String,
        path_map: Vec<(String, String)>,
    },
}

impl LibraryApp {
    pub(crate) fn cancel_job(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(token) = &self.job_token {
            token.cancel();
            return;
        }
        if self.busy {
            self.toast_info("Nothing to cancel.", window, cx);
        }
        let _ = window;
    }

    fn begin_job(&mut self, label: &str) -> Option<JobToken> {
        if self.busy {
            return None;
        }
        let token = JobToken::new();
        self.busy = true;
        self.job_token = Some(token.clone());
        self.status = label.into();
        Some(token)
    }

    fn finish_job(&mut self) {
        self.busy = false;
        self.job_token = None;
    }

    fn spawn_job(
        &mut self,
        label: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
        work: impl FnOnce(
                &muse_domain::ResolvedSettings,
                &muse_domain::IndexCache,
                &JobToken,
            ) -> Result<JobResult, DomainError>
            + Send
            + 'static,
    ) {
        let Some(token) = self.begin_job(label) else {
            return;
        };
        let Ok(resolved) = resolve_settings(&self.session_settings()) else {
            self.finish_job();
            self.toast_error(
                format!("Open a vault before {}.", label.to_ascii_lowercase()),
                window,
                cx,
            );
            return;
        };
        let cache = Arc::clone(&self.cache);
        let job_label = label.to_string();
        self._job = Some(cx.spawn_in(window, async move |this, cx| {
            let result = cx
                .background_spawn(async move { work(&resolved, cache.as_ref(), &token) })
                .await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.finish_job();
                match result {
                    Ok(job) => this.apply_job_result(job, window, cx),
                    Err(DomainError::JobCancelled { job }) => {
                        let note = format_cancelled(&job, None, None);
                        this.toast_info(note, window, cx);
                    }
                    Err(error) => {
                        this.toast(
                            Toast::error(format!("{job_label} failed"))
                                .detail(recover_status(&error.to_string())),
                            window,
                            cx,
                        );
                    }
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn apply_job_result(&mut self, job: JobResult, window: &mut Window, cx: &mut Context<Self>) {
        match job {
            JobResult::Identify { status } => {
                self.reload_near_misses();
                self.refresh_tracks(window, cx);
                self.status = status.into();
            }
            JobResult::Ingest { status, dest, from } => {
                if let (Some(from), Some(dest)) = (from, dest) {
                    self.retarget_path(&from, &dest, cx);
                }
                self.reload_near_misses();
                self.refresh_tracks(window, cx);
                self.ingest_url.update(cx, |input, cx| {
                    input.set_value("", window, cx);
                });
                self.toast_success(status, window, cx);
            }
            JobResult::Bulk {
                verb,
                undoable,
                switch_collection,
                outcome,
                path_map,
            } => {
                for (from, to) in &path_map {
                    self.retarget_path(from, to, cx);
                }
                let (toast, undo) = outcome.toast(&verb, undoable);
                self.pending_undo = undo;
                self.toast(toast, window, cx);
                if switch_collection {
                    self.go_room(Room::Collection, window, cx);
                } else {
                    self.refresh_tracks(window, cx);
                }
            }
            JobResult::Trash {
                outcome,
                lost_current,
                next_queue_drops,
            } => {
                let mut queue = self.queue.clone();
                for path in &next_queue_drops {
                    self.stop_if_playing(path, cx);
                    queue = drop_queue_path(queue, path);
                }
                if lost_current {
                    self.apply_queue_step(
                        advance_queue(queue, |path| self.is_playable(path), None),
                        cx,
                    );
                } else {
                    self.commit_queue(queue, cx);
                }
                self.selected_path = None;
                self.trash_ask = None;
                let (toast, undo) = outcome.toast("Moved to Trash", true);
                self.pending_undo = undo;
                self.toast(toast, window, cx);
                self.refresh_tracks(window, cx);
            }
            JobResult::Tags { from, dest } => {
                let dest_s = dest.to_string_lossy().into_owned();
                self.covers.evict(&from);
                self.covers.evict(&dest_s);
                self.retarget_path(&from, &dest_s, cx);
                self.selected_path = Some(dest_s.clone());
                self.inspector_cover.update(cx, |input, cx| {
                    input.set_value("", window, cx);
                });
                self.refresh_tracks(window, cx);
                self.toast_success("Tags saved", window, cx);
            }
            JobResult::NearMiss => {
                self.reload_near_misses();
                self.refresh_tracks(window, cx);
            }
            JobResult::Undo { title, path_map } => {
                for (from, to) in &path_map {
                    self.retarget_path(from, to, cx);
                }
                self.pending_undo = None;
                self.refresh_tracks(window, cx);
                self.toast_success(title, window, cx);
            }
        }
    }

    fn retarget_path(&mut self, from: &str, to: &str, cx: &mut Context<Self>) {
        if from == to {
            return;
        }
        if self.selected_path.as_deref() == Some(from) {
            self.selected_path = Some(to.to_string());
        }
        self.covers.evict(from);
        self.covers.evict(to);
        self.commit_queue(retarget_queue(self.queue.clone(), from, to), cx);
        self.retarget_playback(from, to, cx);
    }

    fn retarget_playback(&mut self, from: &str, to: &str, cx: &mut Context<Self>) {
        let current = self
            .player_pending
            .as_deref()
            .or(self.player_snap.path.as_deref());
        if current != Some(from) {
            return;
        }
        let Some(player) = self.player.clone() else {
            return;
        };
        let was_playing = self.player_snap.playing;
        self.load_generation = self.load_generation.wrapping_add(1);
        let gen = self.load_generation;
        let dest = to.to_string();
        self.player_pending = Some(dest.clone());
        self._load = Some(cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move {
                    player.load(&dest)?;
                    if was_playing {
                        player.play()?;
                    }
                    Ok::<_, muse_player::PlayerError>(dest)
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                if this.load_generation != gen {
                    return;
                }
                this.player_pending = None;
                if result.is_ok() {
                    if let Some(player) = &this.player {
                        this.player_snap = player.snapshot();
                    }
                    if let Some(path) = this.player_path() {
                        this.peaks.request(path);
                    }
                }
                cx.notify();
            });
        }));
    }

    fn stop_if_playing(&mut self, path: &str, cx: &mut Context<Self>) {
        if self.player_path().as_deref() != Some(path) {
            return;
        }
        self.load_generation = self.load_generation.wrapping_add(1);
        self.player_pending = None;
        if let Some(player) = &self.player {
            player.stop();
            self.player_snap = player.snapshot();
        }
        cx.notify();
    }

    pub(crate) fn reload_near_misses(&mut self) {
        self.near_misses = resolve_settings(&self.session_settings())
            .ok()
            .and_then(|resolved| read_near_misses(&resolved).ok())
            .map(|records| pending_near_misses(&records))
            .unwrap_or_default();
    }

    pub fn identify_inbox_now(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let cache = Arc::clone(&self.cache);
        self.spawn_job(
            "Identifying inbox",
            window,
            cx,
            move |resolved, _, token| {
                let report = identify_inbox(resolved, cache.as_ref(), None, Some(token), None)?;
                let remaining = cache.count_for_view(Room::Inbox).unwrap_or(0) as usize;
                Ok(JobResult::Identify {
                    status: format_identify_status(&report, remaining),
                })
            },
        );
    }

    pub fn ingest_now(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let url = self.ingest_url.read(cx).value().trim().to_string();
        if !ingest_url_looks_valid(&url) || self.busy {
            return;
        }
        self.spawn_job("Downloading", window, cx, move |resolved, cache, token| {
            let (result, cover) = ingest_url(resolved, cache, &url, Some(token))?;
            let dest = result.surviving_path().map(str::to_string);
            let from = match &result {
                IdentifyResult::Identified { path, .. } | IdentifyResult::NearMiss { path, .. } => {
                    Some(path.clone())
                }
                _ => dest.clone(),
            };
            Ok(JobResult::Ingest {
                status: format_ingest_status(
                    Some(cover.note.as_str()).filter(|note| !note.is_empty()),
                ),
                dest,
                from,
            })
        });
    }

    pub fn save_selected_tags(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(path) = self.selected_path.clone() else {
            return;
        };
        let tags = self.tag_draft(cx);
        let mut fields = BTreeMap::new();
        for schema in &self.schema {
            if let Some(input) = self.inspector_schema.get(&schema.key) {
                fields.insert(schema.key.clone(), input.read(cx).value().to_string());
            }
        }
        let cover_path = self.inspector_cover.read(cx).value().trim().to_string();
        let has_cover = self
            .cache
            .by_path(&path)
            .ok()
            .flatten()
            .map(|track| track.has_cover)
            .unwrap_or(false)
            || !cover_path.is_empty();
        let mut tags = tags;
        tags.has_cover = has_cover;
        self.spawn_job("Saving tags", window, cx, move |resolved, cache, _token| {
            let cover = if cover_path.is_empty() {
                None
            } else {
                let bytes = std::fs::read(&cover_path).map_err(|cause| DomainError::FileIo {
                    op: "read cover",
                    path: cover_path.clone(),
                    cause: cause.to_string(),
                })?;
                Some(CoverInput {
                    mime: cover_mime(&cover_path).to_string(),
                    bytes,
                })
            };
            let dest = save_metadata(
                resolved,
                cache,
                &path,
                &MetadataInput {
                    tags,
                    fields,
                    cover,
                },
            )?;
            Ok(JobResult::Tags { from: path, dest })
        });
    }

    pub fn decide_near_miss(
        &mut self,
        item: NearMissRecord,
        decision: NearMissDecision,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.spawn_job("Reviewing", window, cx, move |resolved, cache, _token| {
            resolve_near_miss(resolved, cache, &item.path, &item.candidate, decision)?;
            Ok(JobResult::NearMiss)
        });
    }

    pub fn ask_trash_selected(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(path) = self.selected_path.clone() else {
            return;
        };
        self.trash_ask = Some(vec![path]);
        if !self.inspector_open {
            self.inspector_open = true;
            self.settings.inspector_open = Some(true);
            self.persist_settings(cx);
        }
        cx.notify();
        let _ = window;
    }

    pub fn cancel_trash(&mut self, cx: &mut Context<Self>) {
        self.trash_ask = None;
        cx.notify();
    }

    pub fn confirm_trash(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(paths) = self.trash_ask.clone() else {
            return;
        };
        self.perform_trash(paths, window, cx);
    }

    fn perform_trash(&mut self, paths: Vec<String>, window: &mut Window, cx: &mut Context<Self>) {
        let lost_current = self
            .queue
            .current
            .as_ref()
            .is_some_and(|current| paths.iter().any(|path| path == current));
        self.spawn_job(
            "Moving to Trash",
            window,
            cx,
            move |resolved, cache, _token| {
                let mut outcome = BulkOutcome {
                    ok: 0,
                    fail: 0,
                    first_failure: None,
                    relocated: Vec::new(),
                    trashed: Vec::new(),
                    last_dest: None,
                };
                let mut dropped = Vec::new();
                for path in &paths {
                    let track = cache.by_path(path).ok().flatten();
                    match delete_unplayable(resolved, cache, path, true) {
                        Ok(result) if result.trashed => {
                            if let Some(trashed) = result.trashed_path {
                                outcome.trashed.push(TrashUndo {
                                    original: path.clone(),
                                    trashed,
                                });
                                dropped.push(path.clone());
                                outcome.ok += 1;
                            }
                        }
                        Ok(_) => {}
                        Err(error) => {
                            outcome.fail += 1;
                            if outcome.first_failure.is_none() {
                                outcome.first_failure = Some(bulk_failure_detail(
                                    track.as_ref().map(|track| track_title(track)).as_deref(),
                                    path,
                                    &error.to_string(),
                                ));
                            }
                        }
                    }
                }
                Ok(JobResult::Trash {
                    outcome,
                    lost_current,
                    next_queue_drops: dropped,
                })
            },
        );
    }

    pub fn undo_last(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(undo) = self.pending_undo.clone() else {
            return;
        };
        match undo {
            PendingUndo::Trash { items } => {
                let count = items.len();
                self.spawn_job("Restoring", window, cx, move |resolved, cache, _token| {
                    let mut path_map = Vec::new();
                    for item in items {
                        let restored =
                            restore_from_trash(resolved, cache, &item.original, &item.trashed)?;
                        path_map.push((item.original, restored.path));
                    }
                    Ok(JobResult::Undo {
                        title: if count == 1 {
                            "Restored from Trash".into()
                        } else {
                            format!("Restored {count} files")
                        },
                        path_map,
                    })
                });
            }
            PendingUndo::Relocate { items } => {
                self.spawn_job(
                    "Undoing move",
                    window,
                    cx,
                    move |resolved, cache, _token| {
                        let mut path_map = Vec::new();
                        for item in items {
                            let dest = relocate_to_room(resolved, cache, &item.path, item.room)?;
                            path_map.push((item.path, dest.to_string_lossy().into_owned()));
                        }
                        Ok(JobResult::Undo {
                            title: "Move undone".into(),
                            path_map,
                        })
                    },
                );
            }
        }
    }

    fn run_bulk(
        &mut self,
        label: &str,
        verb: &str,
        paths: Vec<String>,
        undoable: bool,
        switch_collection: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
        each: impl Fn(
                &muse_domain::ResolvedSettings,
                &muse_domain::IndexCache,
                &str,
            ) -> Result<PathBuf, DomainError>
            + Send
            + 'static,
    ) {
        if paths.is_empty() {
            self.toast_info("Nothing to change", window, cx);
            return;
        }
        let verb = verb.to_string();
        self.spawn_job(label, window, cx, move |resolved, cache, _token| {
            let mut outcome = BulkOutcome {
                ok: 0,
                fail: 0,
                first_failure: None,
                relocated: Vec::new(),
                trashed: Vec::new(),
                last_dest: None,
            };
            let mut path_map = Vec::new();
            for path in &paths {
                let track = cache.by_path(path).ok().flatten();
                let previous_room = track.as_ref().map(|track| track.room);
                match each(resolved, cache, path) {
                    Ok(dest) => {
                        let dest_s = dest.to_string_lossy().into_owned();
                        outcome.ok += 1;
                        outcome.last_dest = Some(dest_s.clone());
                        path_map.push((path.clone(), dest_s.clone()));
                        if undoable {
                            if let Some(room) = previous_room {
                                outcome.relocated.push(RelocateUndo { path: dest_s, room });
                            }
                        }
                    }
                    Err(error) => {
                        outcome.fail += 1;
                        if outcome.first_failure.is_none() {
                            outcome.first_failure = Some(bulk_failure_detail(
                                track.as_ref().map(|track| track_title(track)).as_deref(),
                                path,
                                &error.to_string(),
                            ));
                        }
                    }
                }
            }
            Ok(JobResult::Bulk {
                verb,
                undoable,
                switch_collection,
                outcome,
                path_map,
            })
        });
    }

    fn selected_record(&self) -> Option<TrackRecord> {
        self.selected_path
            .as_ref()
            .and_then(|path| self.cache.by_path(path).ok().flatten())
    }

    pub fn run_write_action(
        &mut self,
        id: TrackActionId,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(track) = self.selected_record() else {
            return;
        };
        let path = track.path.clone();
        match id {
            TrackActionId::Identify => self.run_bulk(
                "Identifying",
                "Identified",
                vec![path],
                false,
                false,
                window,
                cx,
                |resolved, cache, path| {
                    let result =
                        identify_path(resolved, cache, path, IdentifyPathOptions::default())?;
                    Ok(PathBuf::from(result.surviving_path().unwrap_or(path)))
                },
            ),
            TrackActionId::Process => {
                if !(track.playable && !track.processed && track.room == Room::Inbox) {
                    return;
                }
                self.run_bulk(
                    "Marking processed",
                    "Processed",
                    vec![path],
                    false,
                    true,
                    window,
                    cx,
                    |resolved, cache, path| mark_processed(resolved, cache, path),
                );
            }
            TrackActionId::DjOn => {
                if !(track.processed && track.room != Room::Dj) {
                    return;
                }
                self.run_bulk(
                    "Moving DJ library",
                    "Added to DJ",
                    vec![path],
                    true,
                    false,
                    window,
                    cx,
                    |resolved, cache, path| set_dj_library(resolved, cache, path, true),
                );
            }
            TrackActionId::DjOff => {
                if track.room != Room::Dj {
                    return;
                }
                self.run_bulk(
                    "Moving DJ library",
                    "Removed from DJ",
                    vec![path],
                    true,
                    false,
                    window,
                    cx,
                    |resolved, cache, path| set_dj_library(resolved, cache, path, false),
                );
            }
            TrackActionId::Cold => {
                if track.room == Room::Cold {
                    return;
                }
                self.run_bulk(
                    "Moving to cold storage",
                    "Moved to cold storage",
                    vec![path],
                    true,
                    false,
                    window,
                    cx,
                    |resolved, cache, path| move_to_cold(resolved, cache, path),
                );
            }
            TrackActionId::Trash => self.ask_trash_selected(window, cx),
            _ => {}
        }
    }

    pub(crate) fn tag_draft(&self, cx: &gpui_kit::App) -> AudioTags {
        let read = |input: &gpui_kit::Entity<gpui_kit::component::input::InputState>| {
            let value = input.read(cx).value().to_string();
            if value.trim().is_empty() {
                None
            } else {
                Some(value)
            }
        };
        AudioTags {
            title: read(&self.inspector_title),
            artist: read(&self.inspector_artist),
            album_artist: read(&self.inspector_album_artist),
            album: read(&self.inspector_album),
            date: read(&self.inspector_date),
            track_number: read(&self.inspector_track_number),
            genres: read(&self.inspector_genres),
            remixer: read(&self.inspector_remixer),
            label: read(&self.inspector_label),
            bpm: None,
            key: None,
            has_cover: false,
        }
    }

    pub(crate) fn tags_dirty(&self, record: &TrackRecord, cx: &gpui_kit::App) -> bool {
        let draft = self.tag_draft(cx);
        let cover = self.inspector_cover.read(cx).value();
        if !cover.trim().is_empty() {
            return true;
        }
        opt_ne(draft.title.as_deref(), record.title.as_deref())
            || opt_ne(draft.artist.as_deref(), record.artist.as_deref())
            || opt_ne(
                draft.album_artist.as_deref(),
                record.album_artist.as_deref(),
            )
            || opt_ne(draft.album.as_deref(), record.album.as_deref())
            || opt_ne(draft.date.as_deref(), record.date.as_deref())
            || opt_ne(
                draft.track_number.as_deref(),
                record.track_number.as_deref(),
            )
            || opt_ne(draft.genres.as_deref(), record.genres.as_deref())
            || opt_ne(draft.remixer.as_deref(), record.remixer.as_deref())
            || opt_ne(draft.label.as_deref(), record.label.as_deref())
    }

    pub fn set_inspector_tag(
        &mut self,
        field: &str,
        value: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let value = value.into();
        let input = match field {
            "title" => &self.inspector_title,
            "artist" => &self.inspector_artist,
            "album_artist" => &self.inspector_album_artist,
            "album" => &self.inspector_album,
            "date" => &self.inspector_date,
            "track_number" => &self.inspector_track_number,
            "genres" => &self.inspector_genres,
            "remixer" => &self.inspector_remixer,
            "label" => &self.inspector_label,
            "cover" => &self.inspector_cover,
            _ => return,
        };
        input.update(cx, |input, cx| {
            input.set_value(value, window, cx);
        });
    }

    pub fn set_ingest_url(
        &mut self,
        url: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let url = url.into();
        self.ingest_url.update(cx, |input, cx| {
            input.set_value(url, window, cx);
        });
    }

    pub fn trash_pending(&self) -> bool {
        self.trash_ask.is_some()
    }

    pub fn near_miss_count(&self) -> usize {
        self.near_misses.len()
    }

    pub fn busy(&self) -> bool {
        self.busy
    }

    pub(crate) fn browse_cover(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        self._browse = Some(cx.spawn_in(window, async move |this, cx| {
            let path = cx
                .background_spawn(async move { crate::host::pick_cover_file("Choose cover art") })
                .await;
            let _ = this.update_in(cx, |this, window, cx| {
                if let Some(path) = path {
                    this.inspector_cover.update(cx, |input, cx| {
                        input.set_value(path, window, cx);
                    });
                }
                cx.notify();
            });
        }));
    }
}

fn opt_ne(left: Option<&str>, right: Option<&str>) -> bool {
    left.unwrap_or("").trim() != right.unwrap_or("").trim()
}

pub(crate) fn near_miss_copy(item: &NearMissRecord) -> (String, String, i64) {
    let left = file_stem_name(&item.path);
    let right = file_stem_name(&item.candidate);
    let pct = (item.similarity * 100.0).round() as i64;
    (left, right, pct)
}
