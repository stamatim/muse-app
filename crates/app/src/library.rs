//! Library window: rooms, table, inspector, and player bar.

mod inspector;
mod player_bar;
mod queue_panel;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::slider::{SliderEvent, SliderState};
use gpui_kit::component::table::{DataTable, TableEvent, TableState};
use gpui_kit::component::{ActiveTheme as _, Icon, IconName, Sizable as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, App, AppContext as _, Context, Entity, FontWeight, InteractiveElement as _,
    IntoElement, KeyDownEvent, MouseButton, MouseMoveEvent, ParentElement as _, Pixels, Render,
    SharedString, StatefulInteractiveElement as _, Styled as _, Subscription, Task,
    TestSupportExt as _, Window,
};
use muse_domain::{
    format_bpm, format_key, library_draft_from_track, save_library_fields, AppSettings, IndexCache,
    KeyNotation, LibraryFieldDraft, SortDir, TrackRecord, TrackSort,
};
use muse_player::{PeakExtractor, PeakView, Player, Snapshot};

use crate::covers::{peaks_cache_dir, CoverStore, COVER_CONCURRENCY};
use crate::playback::{clamp_speed, DEFAULT_SPEED};
use crate::queue::{
    advance_queue, clear_queued, cycle_repeat, empty_queue, jump_queued, load_persisted_queue,
    move_queued, queue_add, queue_play_next, remove_queued, save_queue_file, set_shuffle,
    track_ended, upcoming, Queue, QueueStep, RepeatMode,
};
use crate::scrubber::{
    begin_drag, display_ratio, end_drag, ignore_playback_tick, move_drag, peaks_for_path,
    ratio_from_pointer, DragPhase, DragState, ScrubBounds, SEEK_THROTTLE_MS,
};
use crate::space::sidebar as sidebar_space;
use crate::table::TrackTableDelegate;
use crate::tracks::Track;

pub use muse_domain::Room;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FocusKind {
    Table,
    Search,
    Bpm,
    Key,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct RoomCounts {
    pub inbox: i64,
    pub collection: i64,
    pub dj: i64,
    pub cold: i64,
}

impl RoomCounts {
    fn for_room(self, room: Room) -> i64 {
        match room {
            Room::Inbox => self.inbox,
            Room::Collection => self.collection,
            Room::Dj => self.dj,
            Room::Cold => self.cold,
        }
    }
}

pub struct LibraryOpen {
    pub cache: IndexCache,
    pub settings: AppSettings,
    pub vault_label: String,
    pub open_error: Option<String>,
    pub enable_player: bool,
    /// `queue.json` beside settings.json. None skips load/save (headless tests).
    pub queue_path: Option<PathBuf>,
}

pub struct LibraryApp {
    cache: Arc<IndexCache>,
    settings: AppSettings,
    table: Entity<TableState<TrackTableDelegate>>,
    search: Entity<InputState>,
    inspector_bpm: Entity<InputState>,
    inspector_key: Entity<InputState>,
    volume: Entity<SliderState>,
    room: Room,
    search_query: String,
    vault_label: SharedString,
    status: SharedString,
    open_error: Option<SharedString>,
    inspector_open: bool,
    selected_path: Option<String>,
    key_notation: KeyNotation,
    dj_available: bool,
    counts: RoomCounts,
    focus: FocusKind,
    player: Option<Arc<Player>>,
    player_snap: Snapshot,
    player_pending: Option<String>,
    speed: f64,
    muted: bool,
    last_volume: f32,
    load_generation: u64,
    queue: Queue,
    queue_path: Option<PathBuf>,
    queue_save_gen: u64,
    queue_open: bool,
    covers: CoverStore,
    peaks: PeakExtractor,
    peak_view: PeakView,
    scrub_bounds: Option<ScrubBounds>,
    scrub_drag: DragState,
    _clock: Option<Task<()>>,
    _load: Option<Task<()>>,
    _cover_tasks: Vec<Task<()>>,
    _queue_save: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

impl LibraryApp {
    pub fn new(
        tracks: Vec<Track>,
        vault_label: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let cache = IndexCache::memory().expect("memory cache");
        for track in &tracks {
            let _ = cache.upsert(&track.record);
        }
        Self::open(
            LibraryOpen {
                cache,
                settings: AppSettings::default(),
                vault_label: vault_label.into().to_string(),
                open_error: None,
                enable_player: false,
                queue_path: None,
            },
            window,
            cx,
        )
    }

    pub fn with_open_error(
        tracks: Vec<Track>,
        vault_label: impl Into<SharedString>,
        error: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let cache = IndexCache::memory().expect("memory cache");
        for track in &tracks {
            let _ = cache.upsert(&track.record);
        }
        Self::open(
            LibraryOpen {
                cache,
                settings: AppSettings::default(),
                vault_label: vault_label.into().to_string(),
                open_error: Some(error.into()),
                enable_player: false,
                queue_path: None,
            },
            window,
            cx,
        )
    }

    pub fn from_open(open: LibraryOpen, window: &mut Window, cx: &mut Context<Self>) -> Self {
        Self::open(open, window, cx)
    }

    fn open(open: LibraryOpen, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let LibraryOpen {
            cache,
            settings,
            vault_label,
            open_error,
            enable_player,
            queue_path,
        } = open;
        let cache = Arc::new(cache);
        let failed_open = open_error.is_some();
        // A failed open must not touch queue.json. An empty or unread playable
        // set must not prune (Syncthing lag, empty cache) — and we never write
        // until the user actually changes the queue.
        let queue_path = if failed_open { None } else { queue_path };
        let queue = if failed_open {
            empty_queue(1)
        } else {
            let playable = cache.playable_paths().ok().filter(|set| !set.is_empty());
            load_persisted_queue(
                queue_path.as_deref(),
                settings.queue.as_ref(),
                playable.as_ref(),
            )
        };
        let key_notation = settings.key_notation.unwrap_or(KeyNotation::Camelot);
        let dj_available = settings
            .dj_library_path
            .as_deref()
            .map(str::trim)
            .is_some_and(|value| !value.is_empty());
        let inspector_open = settings.inspector_open != Some(false);
        let speed = clamp_speed(settings.playback_speed.unwrap_or(DEFAULT_SPEED));
        let muted = settings.muted.unwrap_or(false);
        let volume_value = settings.volume.unwrap_or(1.0).clamp(0.0, 1.0) as f32;
        let vault = settings
            .vault_path
            .as_deref()
            .map(std::path::Path::new)
            .filter(|path| !path.as_os_str().is_empty());
        let covers = CoverStore::new(crate::covers::cover_cache_dir(vault));
        let peaks = PeakExtractor::with_cache_dir(peaks_cache_dir(vault));

        let table = {
            let cache = Arc::clone(&cache);
            let covers = covers.clone();
            cx.new(|cx| {
                TableState::new(
                    TrackTableDelegate::new(cache, key_notation, covers),
                    window,
                    cx,
                )
                .row_selectable(true)
                .col_selectable(false)
                .cell_selectable(false)
                .col_resizable(true)
                .sortable(true)
            })
        };
        let search = cx.new(|cx| InputState::new(window, cx).placeholder("Title, artist, album"));
        let inspector_bpm = cx.new(|cx| InputState::new(window, cx).placeholder("128"));
        let inspector_key = cx.new(|cx| {
            InputState::new(window, cx).placeholder(if key_notation == KeyNotation::Musical {
                "Am"
            } else {
                "8A"
            })
        });
        let volume = cx.new(|_| {
            SliderState::new()
                .min(0.0)
                .max(1.0)
                .step(0.01)
                .default_value(if muted { 0.0 } else { volume_value })
        });

        let player = enable_player.then(|| {
            let player = Arc::new(Player::start());
            player.set_volume(if muted { 0.0 } else { volume_value });
            player.set_speed(speed as f32);
            player
        });
        let player_snap = player
            .as_ref()
            .map(|player| player.snapshot())
            .unwrap_or_else(idle_snapshot);

        let counts = counts_from(&cache);
        let visible = table.read(cx).delegate().tracks.len();
        let status = match &open_error {
            Some(error) => SharedString::from(error.clone()),
            None => SharedString::from(format!("{visible} tracks")),
        };

        let mut this = Self {
            cache,
            settings,
            table,
            search,
            inspector_bpm,
            inspector_key,
            volume,
            room: Room::Inbox,
            search_query: String::new(),
            vault_label: vault_label.into(),
            status,
            open_error: open_error.map(SharedString::from),
            inspector_open,
            selected_path: None,
            key_notation,
            dj_available,
            counts,
            focus: FocusKind::Table,
            player,
            player_snap,
            player_pending: None,
            speed,
            muted,
            last_volume: volume_value.max(0.05),
            load_generation: 0,
            queue,
            queue_path,
            queue_save_gen: 0,
            queue_open: false,
            covers,
            peaks,
            peak_view: PeakView {
                path: None,
                buckets: None,
                error: None,
                loading: false,
            },
            scrub_bounds: None,
            scrub_drag: DragState::default(),
            _clock: None,
            _load: None,
            _cover_tasks: Vec::new(),
            _queue_save: None,
            _subs: Vec::new(),
        };
        this.bind_events(window, cx);
        this.ensure_covers(cx);
        this.refresh_status();
        this
    }

    fn bind_events(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let table = self.table.clone();
        let search = self.search.clone();
        let bpm = self.inspector_bpm.clone();
        let key = self.inspector_key.clone();
        let volume = self.volume.clone();

        let mut subs = Vec::new();
        subs.push(
            cx.subscribe_in(&table, window, |this, _, event, window, cx| match event {
                TableEvent::SelectRow(ix) => this.select_row(*ix, window, cx),
                TableEvent::DoubleClickedRow(ix) => {
                    this.select_row(*ix, window, cx);
                    this.play_selected(window, cx);
                }
                TableEvent::SelectCell(ix, _) | TableEvent::DoubleClickedCell(ix, _) => {
                    let play = matches!(event, TableEvent::DoubleClickedCell(_, _));
                    this.select_row(*ix, window, cx);
                    if play {
                        this.play_selected(window, cx);
                    }
                }
                _ => {}
            }),
        );
        subs.push(cx.subscribe_in(
            &search,
            window,
            |this, state, event, window, cx| match event {
                InputEvent::Change => {
                    this.search_query = state.read(cx).value().to_string();
                    this.refresh_tracks(window, cx);
                }
                InputEvent::Focus => this.focus = FocusKind::Search,
                InputEvent::Blur => this.focus = FocusKind::Table,
                _ => {}
            },
        ));
        subs.push(
            cx.subscribe_in(&bpm, window, |this, _, event, window, cx| match event {
                InputEvent::Focus => this.focus = FocusKind::Bpm,
                InputEvent::Blur | InputEvent::PressEnter { .. } => {
                    this.commit_library_fields(window, cx);
                    if matches!(event, InputEvent::Blur) {
                        this.focus = FocusKind::Table;
                    }
                }
                _ => {}
            }),
        );
        subs.push(
            cx.subscribe_in(&key, window, |this, _, event, window, cx| match event {
                InputEvent::Focus => this.focus = FocusKind::Key,
                InputEvent::Blur | InputEvent::PressEnter { .. } => {
                    this.commit_library_fields(window, cx);
                    if matches!(event, InputEvent::Blur) {
                        this.focus = FocusKind::Table;
                    }
                }
                _ => {}
            }),
        );
        subs.push(cx.subscribe(&volume, |this, _, event: &SliderEvent, cx| {
            if let SliderEvent::Change(value) = event {
                let volume = value.start().clamp(0.0, 1.0);
                this.muted = volume == 0.0;
                if volume > 0.0 {
                    this.last_volume = volume;
                    this.settings.volume = Some(f64::from(volume));
                }
                this.settings.muted = Some(this.muted);
                if let Some(player) = &this.player {
                    player.set_volume(volume);
                }
                cx.notify();
            }
        }));
        self._subs = subs;

        if self.player.is_some() {
            self._clock = Some(cx.spawn_in(window, async move |this, cx| loop {
                cx.background_executor()
                    .timer(Duration::from_millis(50))
                    .await;
                if this
                    .update_in(cx, |this, _, cx| {
                        this.poll_player(cx);
                    })
                    .is_err()
                {
                    break;
                }
            }));
        }
    }

    fn poll_player(&mut self, cx: &mut Context<Self>) {
        let Some(player) = &self.player else {
            return;
        };
        let snap = player.snapshot();
        let ended = track_ended(&self.player_snap, &snap);
        let changed = snap.playing != self.player_snap.playing
            || snap.ended != self.player_snap.ended
            || snap.path != self.player_snap.path
            || (snap.position_secs - self.player_snap.position_secs).abs() > 0.04
            || (snap.volume - self.player_snap.volume).abs() > 0.01
            || (snap.speed - self.player_snap.speed).abs() > 0.01;
        self.player_snap = snap;
        if let Some(path) = self.player_path() {
            self.peaks.request(path);
        }
        let peaks = self.peaks.peek();
        let peaks_changed = peaks != self.peak_view;
        self.peak_view = peaks;
        if ended {
            self.handle_track_ended(cx);
            return;
        }
        if (changed && !ignore_playback_tick(self.scrub_drag.phase)) || peaks_changed {
            cx.notify();
        }
    }

    pub fn handle_track_ended(&mut self, cx: &mut Context<Self>) {
        let step = advance_queue(self.queue.clone(), |path| self.is_playable(path), None);
        self.apply_queue_step(step, cx);
    }

    fn refresh_tracks(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let search = self.search_query.clone();
        let room = self.room;
        let selected = self.selected_path.clone();
        let mut next_ix = None;
        self.table.update(cx, |table, cx| {
            {
                let delegate = table.delegate_mut();
                delegate.set_room(room);
                delegate.set_search(search);
                delegate.reload();
                if let Some(path) = selected.as_deref() {
                    next_ix = delegate
                        .tracks
                        .iter()
                        .position(|track| track.path() == path);
                }
            }
            table.refresh(cx);
            if let Some(ix) = next_ix {
                table.set_selected_row(ix, cx);
            } else {
                table.clear_selection(cx);
            }
        });
        self.counts = counts_from(&self.cache);
        if next_ix.is_none() {
            self.selected_path = None;
            self.fill_inspector(None, window, cx);
        }
        self.ensure_covers(cx);
        self.refresh_status();
        cx.notify();
    }

    fn refresh_status(&mut self) {
        if self.open_error.is_some() {
            return;
        }
        let n = self.counts.for_room(self.room);
        let label = room_label(self.room);
        self.status = format!("{n} in {label}").into();
    }

    fn select_row(&mut self, ix: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.commit_library_fields(window, cx);
        let track = self.table.read(cx).delegate().tracks.get(ix).cloned();
        self.selected_path = track.as_ref().map(|track| track.path().to_string());
        self.fill_inspector(track.as_ref().map(|track| &track.record), window, cx);
        self.ensure_covers(cx);
        self.focus = FocusKind::Table;
        cx.notify();
    }

    fn fill_inspector(
        &mut self,
        record: Option<&TrackRecord>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let (bpm, key) = record
            .map(|record| {
                let (bpm, stored) = library_draft_from_track(record);
                let key = if stored.is_empty() {
                    String::new()
                } else {
                    format_key(Some(&stored), self.key_notation)
                };
                (bpm, key)
            })
            .unwrap_or_default();
        self.inspector_bpm.update(cx, |input, cx| {
            input.set_value(bpm, window, cx);
        });
        self.inspector_key.update(cx, |input, cx| {
            input.set_value(key, window, cx);
        });
    }

    pub fn commit_library_fields(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(path) = self.selected_path.clone() else {
            return;
        };
        let bpm = self.inspector_bpm.read(cx).value().to_string();
        let key = self.inspector_key.read(cx).value().to_string();
        let draft = LibraryFieldDraft {
            bpm: Some(Some(bpm)),
            key: Some(Some(key)),
        };
        match save_library_fields(self.cache.as_ref(), &path, &draft) {
            Ok(Some(record)) => {
                let track = Track::from_record(record.clone());
                self.table.update(cx, |table, cx| {
                    table.delegate_mut().replace_record(track);
                    table.refresh(cx);
                });
                self.fill_inspector(Some(&record), window, cx);
                self.status = format!("Saved BPM & key · {}", format_bpm(record.bpm)).into();
            }
            Ok(None) => {}
            Err(error) => {
                self.status = format!("{error}").into();
            }
        }
        cx.notify();
    }

    pub fn switch_room(&mut self, room: Room, window: &mut Window, cx: &mut Context<Self>) {
        self.go_room(room, window, cx);
    }

    fn go_room(&mut self, room: Room, window: &mut Window, cx: &mut Context<Self>) {
        if room == Room::Dj && !self.dj_available {
            return;
        }
        if self.room == room {
            return;
        }
        self.commit_library_fields(window, cx);
        self.room = room;
        self.refresh_tracks(window, cx);
    }

    pub fn table(&self) -> Entity<TableState<TrackTableDelegate>> {
        self.table.clone()
    }

    pub fn titles(&self, cx: &App) -> Vec<String> {
        self.table.read(cx).delegate().titles()
    }

    pub fn tracks(&self, cx: &App) -> Vec<Track> {
        self.table.read(cx).delegate().tracks.clone()
    }

    pub fn select_index(&mut self, ix: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.table.update(cx, |table, cx| {
            table.set_selected_row(ix, cx);
        });
        self.select_row(ix, window, cx);
    }

    pub fn selected_row(&self, cx: &App) -> Option<usize> {
        self.table.read(cx).selected_row()
    }

    pub fn selected_track<'a>(&'a self, cx: &'a App) -> Option<&'a Track> {
        let ix = self.selected_row(cx)?;
        self.table.read(cx).delegate().tracks.get(ix)
    }

    pub fn room(&self) -> Room {
        self.room
    }

    pub fn heading_label(&self) -> String {
        let count = self.counts.for_room(self.room);
        format!("{} · {count}", room_label(self.room))
    }

    pub fn inspector_open(&self) -> bool {
        self.inspector_open
    }

    pub fn player_playing(&self) -> bool {
        self.player_snap.playing
    }

    pub fn player_path(&self) -> Option<String> {
        self.player_pending
            .clone()
            .or_else(|| self.player_snap.path.clone())
    }

    pub fn now_playing_path(&self) -> Option<String> {
        self.player_path().or_else(|| self.queue.current.clone())
    }

    pub fn player_speed(&self) -> f64 {
        self.speed
    }

    pub fn seek_ratio(&mut self, ratio: f64) {
        let duration = self.player_snap.duration_secs;
        if duration <= 0.0 {
            return;
        }
        if let Some(player) = &self.player {
            let _ = player.seek((ratio.clamp(0.0, 1.0) * duration).max(0.0));
            self.player_snap = player.snapshot();
        }
    }

    pub fn apply_speed(&mut self, speed: f64) {
        let next = clamp_speed(speed);
        if (next - self.speed).abs() < f64::EPSILON {
            return;
        }
        self.speed = next;
        self.settings.playback_speed = Some(next);
        if let Some(player) = &self.player {
            player.set_speed(next as f32);
            self.player_snap = player.snapshot();
        }
    }

    pub fn set_search(
        &mut self,
        query: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.search_query = query.into();
        let value = self.search_query.clone();
        self.search.update(cx, |input, cx| {
            input.set_value(value, window, cx);
        });
        self.refresh_tracks(window, cx);
    }

    pub fn search_query(&self) -> &str {
        &self.search_query
    }

    pub fn inspector_bpm_value(&self, cx: &App) -> String {
        self.inspector_bpm.read(cx).value().to_string()
    }

    pub fn inspector_key_value(&self, cx: &App) -> String {
        self.inspector_key.read(cx).value().to_string()
    }

    pub fn set_inspector_fields(
        &mut self,
        bpm: impl Into<String>,
        key: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let bpm = bpm.into();
        let key = key.into();
        self.inspector_bpm.update(cx, |input, cx| {
            input.set_value(bpm, window, cx);
        });
        self.inspector_key.update(cx, |input, cx| {
            input.set_value(key, window, cx);
        });
    }

    pub fn dj_available(&self) -> bool {
        self.dj_available
    }

    pub fn counts(&self) -> RoomCounts {
        self.counts
    }

    pub fn muted(&self) -> bool {
        self.muted
    }

    pub fn sort_by(&self, cx: &App) -> TrackSort {
        self.table.read(cx).delegate().sort_by()
    }

    pub fn sort_dir(&self, cx: &App) -> SortDir {
        self.table.read(cx).delegate().sort_dir()
    }

    pub fn apply_sort(&mut self, sort: TrackSort, dir: SortDir, cx: &mut Context<Self>) {
        self.table.update(cx, |table, cx| {
            table.delegate_mut().apply_sort(sort, dir);
            table.refresh(cx);
            cx.notify();
        });
        self.refresh_status();
        cx.notify();
    }

    pub fn toggle_mute(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.muted = !self.muted;
        let volume = if self.muted {
            0.0
        } else {
            self.last_volume.clamp(0.05, 1.0)
        };
        self.settings.muted = Some(self.muted);
        if !self.muted {
            self.settings.volume = Some(f64::from(volume));
        }
        if let Some(player) = &self.player {
            player.set_volume(volume);
        }
        self.volume.update(cx, |slider, cx| {
            slider.set_value(volume, window, cx);
        });
        cx.notify();
    }

    pub fn lookup_track(&self, path: &str, cx: &App) -> Option<Track> {
        if let Some(track) = self
            .table
            .read(cx)
            .delegate()
            .tracks
            .iter()
            .find(|track| track.path() == path)
        {
            return Some(track.clone());
        }
        self.cache
            .by_path(path)
            .ok()
            .flatten()
            .map(Track::from_record)
    }

    pub fn cover_src(&self, path: Option<&str>) -> Option<PathBuf> {
        path.and_then(|path| self.covers.peek(path).flatten())
    }

    pub fn cover_peek(&self, path: &str) -> Option<Option<PathBuf>> {
        self.covers.peek(path)
    }

    pub fn queue(&self) -> &Queue {
        &self.queue
    }

    pub fn upcoming(&self) -> Vec<String> {
        upcoming(&self.queue)
    }

    pub fn queue_open(&self) -> bool {
        self.queue_open
    }

    pub fn player_progress(&self) -> f64 {
        let duration = self.player_duration();
        let progress = if duration <= 0.0 {
            0.0
        } else {
            (self.player_snap.position_secs / duration).clamp(0.0, 1.0)
        };
        display_ratio(self.scrub_drag.ratio, None, progress)
    }

    pub fn player_duration(&self) -> f64 {
        if self.player_snap.duration_secs > 0.0 {
            self.player_snap.duration_secs
        } else {
            0.0
        }
    }

    pub fn player_position(&self) -> f64 {
        if self.scrub_drag.phase == DragPhase::Dragging {
            return self.player_progress() * self.player_duration();
        }
        self.player_snap.position_secs
    }

    pub fn scrub_ratio_at(&self, x: f32) -> Option<f64> {
        self.scrub_bounds
            .map(|bounds| ratio_from_pointer(x, bounds))
    }

    pub fn file_peaks(&self) -> Option<&[f32]> {
        peaks_for_path(
            self.player_path().as_deref(),
            self.peak_view.path.as_deref(),
            self.peak_view.buckets.as_deref(),
        )
    }

    pub fn is_playable(&self, path: &str) -> bool {
        self.cache
            .by_path(path)
            .ok()
            .flatten()
            .map(|track| track.playable)
            .unwrap_or(false)
    }

    fn playable_list(&self, cx: &App) -> Vec<String> {
        self.table
            .read(cx)
            .delegate()
            .tracks
            .iter()
            .filter(|track| track.record.playable)
            .map(|track| track.path().to_string())
            .collect()
    }

    fn ensure_covers(&mut self, cx: &mut Context<Self>) {
        let mut paths: Vec<String> = self
            .table
            .read(cx)
            .delegate()
            .tracks
            .iter()
            .map(|track| track.path().to_string())
            .collect();
        if let Some(path) = &self.selected_path {
            paths.push(path.clone());
        }
        if let Some(path) = self.player_path() {
            paths.push(path);
        }
        let work = self.covers.take_work(paths, COVER_CONCURRENCY);
        for path in work {
            let store = self.covers.clone();
            self._cover_tasks.push(cx.spawn(async move |this, cx| {
                let resolved = cx
                    .background_spawn({
                        let store = store.clone();
                        let path = path.clone();
                        async move { store.resolve(&path) }
                    })
                    .await;
                store.remember(path, resolved);
                let _ = this.update(cx, |this, cx| {
                    this.table.update(cx, |_, cx| cx.notify());
                    this.ensure_covers(cx);
                    cx.notify();
                });
            }));
        }
    }

    fn queue_debounce_ms() -> u64 {
        std::env::var("MUSE_SETTINGS_DEBOUNCE")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(40)
    }

    fn persist_queue(&mut self, cx: &mut Context<Self>) {
        if self.queue_path.is_none() {
            return;
        }
        self.queue_save_gen = self.queue_save_gen.wrapping_add(1);
        let gen = self.queue_save_gen;
        let wait = Self::queue_debounce_ms();
        self._queue_save = Some(cx.spawn(async move |this, cx| {
            if wait > 0 {
                cx.background_executor()
                    .timer(Duration::from_millis(wait))
                    .await;
            }
            let Some((path, queue)) = this
                .update(cx, |this, _cx| {
                    if this.queue_save_gen != gen {
                        return None;
                    }
                    this.queue_path
                        .clone()
                        .map(|path| (path, this.queue.clone()))
                })
                .ok()
                .flatten()
            else {
                return;
            };
            let _ = cx
                .background_spawn(async move { save_queue_file(&queue, &path) })
                .await;
        }));
    }

    /// Write the current queue immediately. Tests use this instead of waiting on the debounce.
    pub fn flush_queue_persist(&mut self, cx: &mut Context<Self>) {
        let Some(path) = self.queue_path.clone() else {
            return;
        };
        self.queue_save_gen = self.queue_save_gen.wrapping_add(1);
        let queue = self.queue.clone();
        self._queue_save = Some(cx.spawn(async move |_, cx| {
            let _ = cx
                .background_spawn(async move { save_queue_file(&queue, &path) })
                .await;
        }));
    }

    fn commit_queue(&mut self, queue: Queue, cx: &mut Context<Self>) {
        self.queue = queue;
        self.persist_queue(cx);
        cx.notify();
    }

    fn apply_queue_step(&mut self, step: QueueStep, cx: &mut Context<Self>) {
        self.queue = step.queue;
        self.persist_queue(cx);
        match step.play {
            Some(path) => self.play_or_restart(path, cx),
            None => {
                if let Some(player) = &self.player {
                    player.pause();
                    self.player_snap = player.snapshot();
                }
                cx.notify();
            }
        }
    }

    fn play_or_restart(&mut self, path: String, cx: &mut Context<Self>) {
        if self.player_snap.path.as_deref() == Some(path.as_str()) && self.player_pending.is_none()
        {
            if let Some(player) = &self.player {
                let _ = player.seek(0.0);
                let player = Arc::clone(player);
                self._load = Some(cx.spawn(async move |this, cx| {
                    let _ = cx.background_spawn(async move { player.play() }).await;
                    let _ = this.update(cx, |this, cx| {
                        if let Some(player) = &this.player {
                            this.player_snap = player.snapshot();
                        }
                        cx.notify();
                    });
                }));
            }
            cx.notify();
            return;
        }
        self.play_path(path, cx);
    }

    pub fn play_next_paths(
        &mut self,
        paths: Vec<String>,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let playable: Vec<String> = paths
            .into_iter()
            .filter(|path| self.is_playable(path))
            .collect();
        if playable.is_empty() {
            return;
        }
        let had_current = self.queue.current.is_some();
        let next = queue_play_next(self.queue.clone(), &playable);
        if !had_current {
            if let Some(path) = next.current.clone() {
                self.apply_queue_step(
                    QueueStep {
                        queue: next,
                        play: Some(path),
                        ended: false,
                    },
                    cx,
                );
                return;
            }
        }
        self.commit_queue(next, cx);
    }

    pub fn add_to_queue(&mut self, paths: Vec<String>, cx: &mut Context<Self>) {
        let playable: Vec<String> = paths
            .into_iter()
            .filter(|path| self.is_playable(path))
            .collect();
        if playable.is_empty() {
            return;
        }
        self.commit_queue(queue_add(self.queue.clone(), &playable), cx);
    }

    pub fn move_queue_item(
        &mut self,
        index: usize,
        delta: i32,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.commit_queue(move_queued(self.queue.clone(), index, delta), cx);
    }

    pub fn remove_queue_item(
        &mut self,
        index: usize,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.commit_queue(remove_queued(self.queue.clone(), index), cx);
    }

    pub fn clear_queue(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        self.commit_queue(clear_queued(self.queue.clone()), cx);
    }

    pub fn jump_queued_index(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.apply_queue_step(jump_queued(self.queue.clone(), index), cx);
        let _ = window;
    }

    pub fn toggle_queue_open(&mut self, cx: &mut Context<Self>) {
        self.queue_open = !self.queue_open;
        cx.notify();
    }

    pub fn toggle_shuffle(&mut self, cx: &mut Context<Self>) {
        self.commit_queue(set_shuffle(self.queue.clone(), !self.queue.shuffle), cx);
    }

    pub fn cycle_repeat_mode(&mut self, cx: &mut Context<Self>) {
        self.commit_queue(cycle_repeat(self.queue.clone()), cx);
    }

    pub fn repeat_mode(&self) -> RepeatMode {
        self.queue.repeat
    }

    pub fn shuffle_on(&self) -> bool {
        self.queue.shuffle
    }

    fn now_ms() -> u128 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    }

    pub fn begin_scrub(&mut self, x: f32, window: &mut Window, cx: &mut Context<Self>) {
        let Some(ratio) = self.scrub_ratio_at(x) else {
            return;
        };
        self.scrub_drag = begin_drag(ratio, Self::now_ms());
        self.seek_ratio(ratio);
        cx.notify();
        let _ = window;
    }

    pub fn move_scrub(&mut self, x: f32, live: bool, cx: &mut Context<Self>) {
        let Some(ratio) = self.scrub_ratio_at(x) else {
            return;
        };
        if !live {
            return;
        }
        let (state, seek) = move_drag(self.scrub_drag, ratio, Self::now_ms(), SEEK_THROTTLE_MS);
        self.scrub_drag = state;
        if seek {
            self.seek_ratio(ratio);
        }
        cx.notify();
    }

    pub fn end_scrub(&mut self, cx: &mut Context<Self>) {
        let (ratio, seek) = end_drag(self.scrub_drag);
        self.scrub_drag = DragState::default();
        if seek {
            if let Some(ratio) = ratio {
                self.seek_ratio(ratio);
            }
        }
        cx.notify();
    }

    fn capture_scrub_bounds(&mut self, bounds: gpui_kit::Bounds<Pixels>) {
        let width: f32 = bounds.size.width.into();
        if width < 8.0 {
            return;
        }
        let left: f32 = bounds.origin.x.into();
        self.scrub_bounds = Some(ScrubBounds { left, width });
    }
}

impl Render for LibraryApp {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = cx.theme();
        div()
            .id("muse-kit")
            .test_support()
            .aria_label("Muse")
            .flex()
            .flex_col()
            .size_full()
            .bg(theme.background)
            .text_color(theme.foreground)
            .on_mouse_move(cx.listener(move |this, event: &MouseMoveEvent, _, cx| {
                if this.scrub_drag.phase == DragPhase::Dragging {
                    let x: f32 = event.position.x.into();
                    this.move_scrub(x, true, cx);
                }
            }))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(move |this, _, _, cx| {
                    if this.scrub_drag.phase == DragPhase::Dragging {
                        this.end_scrub(cx);
                    }
                }),
            )
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                if event.keystroke.key.as_str() != "enter" {
                    return;
                }
                match this.focus {
                    FocusKind::Table => this.play_selected(window, cx),
                    FocusKind::Bpm | FocusKind::Key => this.commit_library_fields(window, cx),
                    FocusKind::Search => {}
                }
            }))
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_h_0()
                    .child(self.render_sidebar(cx))
                    .child(self.render_main(cx))
                    .child(self.render_inspector(cx)),
            )
            .child(self.render_player(cx))
            .child(self.render_status(cx))
    }
}

impl LibraryApp {
    fn render_sidebar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let room = self.room;
        let dj_available = self.dj_available;
        let counts = self.counts;
        let sidebar_bg = cx.theme().sidebar;
        let sidebar_accent = cx.theme().sidebar_accent;
        let muted = cx.theme().muted_foreground;
        let icon_active = cx.theme().sidebar_primary;
        div()
            .id("library-nav")
            .test_support()
            .w(px(sidebar_space::WIDTH))
            .h_full()
            .flex()
            .flex_col()
            .px(px(sidebar_space::PAD))
            .py(px(sidebar_space::PAD))
            .gap(px(sidebar_space::GROUP_GAP))
            .bg(sidebar_bg)
            .border_r_1()
            .border_color(cx.theme().sidebar_border)
            .child(
                div()
                    .id("sidebar-heading")
                    .test_support()
                    .flex()
                    .flex_col()
                    .flex_shrink_0()
                    .gap(px(sidebar_space::HEADING_GAP))
                    .px(px(sidebar_space::HEADING_PAD_X))
                    .pb(px(sidebar_space::HEADING_PAD_BOTTOM))
                    .child(
                        div()
                            .id("sidebar-title")
                            .test_support()
                            .aria_label("Muse")
                            .text_lg()
                            .font_weight(FontWeight::BOLD)
                            .child("Muse"),
                    )
                    .child(
                        div()
                            .id("sidebar-caption")
                            .test_support()
                            .text_xs()
                            .text_color(muted)
                            .child("Workshop before the booth"),
                    ),
            )
            .child(
                div()
                    .id("sidebar-rooms")
                    .test_support()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_h_0()
                    .gap(px(sidebar_space::ITEM_GAP))
                    .children(visible_rooms(dj_available).into_iter().map(|entry| {
                        let count = counts.for_room(entry);
                        let active = entry == room;
                        let id = SharedString::from(format!("room-{}", entry.as_str()));
                        let label = room_label(entry);
                        div()
                            .id(id)
                            .test_support()
                            .aria_label(label)
                            .w_full()
                            .h(px(sidebar_space::ITEM_HEIGHT))
                            .min_h(px(sidebar_space::ITEM_HEIGHT))
                            .flex_shrink_0()
                            .px(px(sidebar_space::ITEM_PAD_X))
                            .rounded(px(sidebar_space::ITEM_RADIUS))
                            .flex()
                            .items_center()
                            .gap(px(sidebar_space::ITEM_ICON_GAP))
                            .overflow_hidden()
                            .bg(if active { sidebar_accent } else { sidebar_bg })
                            .hover(move |this| this.bg(sidebar_accent))
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.go_room(entry, window, cx);
                            }))
                            .child(
                                Icon::new(room_icon(entry))
                                    .with_size(px(sidebar_space::ICON_SIZE))
                                    .text_color(if active { icon_active } else { muted }),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .text_sm()
                                    .font_weight(if active {
                                        FontWeight::MEDIUM
                                    } else {
                                        FontWeight::NORMAL
                                    })
                                    .child(label),
                            )
                            .child(
                                div()
                                    .id(SharedString::from(format!("count-{}", entry.as_str())))
                                    .test_support()
                                    .aria_label(count.to_string())
                                    .text_xs()
                                    .text_color(muted)
                                    .child(count.to_string()),
                            )
                    })),
            )
    }

    fn render_main(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let heading = self.heading_label();
        let caption = room_caption(self.room);
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .child(
                div()
                    .px_4()
                    .py_3()
                    .border_b_1()
                    .border_color(cx.theme().border)
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .flex_1()
                                    .gap_1()
                                    .child(
                                        div()
                                            .id("library-heading")
                                            .test_support()
                                            .aria_label(heading.clone())
                                            .text_lg()
                                            .font_weight(FontWeight::SEMIBOLD)
                                            .child(heading),
                                    )
                                    .child(
                                        div()
                                            .id("library-caption")
                                            .test_support()
                                            .aria_label(caption)
                                            .text_xs()
                                            .text_color(cx.theme().muted_foreground)
                                            .child(caption),
                                    ),
                            )
                            .child(self.render_inspector_toggle(cx)),
                    )
                    .child(
                        div()
                            .id("vault-path")
                            .test_support()
                            .aria_label(self.vault_label.clone())
                            .text_xs()
                            .text_color(cx.theme().muted_foreground)
                            .child(self.vault_label.clone()),
                    )
                    .child(
                        Input::new(&self.search)
                            .id("library-search")
                            .prefix(Icon::new(IconName::Search).small())
                            .cleanable(true),
                    ),
            )
            .children(self.open_error.clone().map(|error| {
                div()
                    .id("open-error")
                    .test_support()
                    .aria_label(error.clone())
                    .px_4()
                    .py_3()
                    .border_b_1()
                    .border_color(cx.theme().border)
                    .text_xs()
                    .text_color(cx.theme().danger)
                    .child(error)
            }))
            .child(
                div()
                    .id("track-table")
                    .test_support()
                    .aria_label("Tracks")
                    .flex_1()
                    .min_h_0()
                    .p_2()
                    .child(
                        DataTable::new(&self.table)
                            .with_size(px(48.))
                            .stripe(true)
                            .bordered(true),
                    ),
            )
    }

    fn render_inspector_toggle(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let open = self.inspector_open;
        div()
            .id("inspector-toggle")
            .test_support()
            .aria_label(if open {
                "Hide inspector"
            } else {
                "Show inspector"
            })
            .w(px(40.))
            .h(px(40.))
            .rounded(px(10.))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .when(open, |this| this.bg(cx.theme().secondary))
            .on_click(cx.listener(|this, _, _, cx| {
                this.inspector_open = !this.inspector_open;
                this.settings.inspector_open = Some(this.inspector_open);
                cx.notify();
            }))
            .child(Icon::new(IconName::PanelRight).small())
    }

    fn render_status(&self, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .id("status")
            .test_support()
            .aria_label(self.status.clone())
            .h(px(36.))
            .px_4()
            .flex()
            .items_center()
            .border_t_1()
            .border_color(cx.theme().border)
            .bg(cx.theme().status_bar)
            .text_xs()
            .text_color(cx.theme().muted_foreground)
            .child(self.status.clone())
    }
}

fn counts_from(cache: &IndexCache) -> RoomCounts {
    RoomCounts {
        inbox: cache.count_for_view(Room::Inbox).unwrap_or(0),
        collection: cache.count_for_view(Room::Collection).unwrap_or(0),
        dj: cache.count_for_view(Room::Dj).unwrap_or(0),
        cold: cache.count_for_view(Room::Cold).unwrap_or(0),
    }
}

fn visible_rooms(dj_available: bool) -> Vec<Room> {
    if dj_available {
        vec![Room::Inbox, Room::Collection, Room::Dj, Room::Cold]
    } else {
        vec![Room::Inbox, Room::Collection, Room::Cold]
    }
}

pub fn room_label(room: Room) -> &'static str {
    match room {
        Room::Inbox => "Inbox",
        Room::Collection => "Collection",
        Room::Dj => "DJ library",
        Room::Cold => "Cold storage",
    }
}

pub fn room_caption(room: Room) -> &'static str {
    match room {
        Room::Inbox => {
            "Files dropped in Finder show up here. Identify to resolve keepers. A download is not identity."
        }
        Room::Collection => "Processed keepers. Search and sort stay in this room.",
        Room::Dj => "Tracks in the DJ folder. Toggle lives on a processed track.",
        Room::Cold => "Same-format losers. They stay on disk.",
    }
}

fn room_icon(room: Room) -> IconName {
    match room {
        Room::Inbox => IconName::Inbox,
        Room::Collection => IconName::Folder,
        Room::Dj => IconName::Star,
        Room::Cold => IconName::FolderClosed,
    }
}

fn idle_snapshot() -> Snapshot {
    Snapshot {
        path: None,
        playing: false,
        ended: false,
        position_secs: 0.0,
        duration_secs: 0.0,
        sample_rate: 0,
        channels: 0,
        output_sample_rate: 0,
        output_host: "idle".into(),
        volume: 1.0,
        speed: 1.0,
        visualizer: Default::default(),
        error: None,
    }
}
