//! gpui-kit DataTable delegate backed by `muse-domain` room queries.

use std::sync::Arc;

use gpui_kit::component::menu::PopupMenu;
use gpui_kit::component::table::{Column, ColumnSort, TableDelegate, TableState};
use gpui_kit::component::ActiveTheme as _;
use gpui_kit::{
    div, App, Context, InteractiveElement as _, IntoElement, ParentElement as _, SharedString,
    StatefulInteractiveElement as _, Styled as _, TestSupportExt as _, WeakEntity, Window,
};

use crate::library::LibraryApp;
use crate::track_actions::actions_for_tracks;
use muse_domain::{IndexCache, KeyNotation, Room, SortDir, TrackQuery, TrackSort};

use crate::cover_el::cover_element;
use crate::covers::CoverStore;
use crate::tracks::Track;

pub struct TrackTableDelegate {
    cache: Arc<IndexCache>,
    pub tracks: Vec<Track>,
    columns: Vec<Column>,
    room: Room,
    search: String,
    sort_by: TrackSort,
    sort_dir: SortDir,
    key_notation: KeyNotation,
    covers: CoverStore,
    owner: Option<WeakEntity<LibraryApp>>,
}

impl TrackTableDelegate {
    pub fn new(cache: Arc<IndexCache>, key_notation: KeyNotation, covers: CoverStore) -> Self {
        let mut this = Self {
            cache,
            tracks: Vec::new(),
            columns: columns(),
            room: Room::Inbox,
            search: String::new(),
            sort_by: TrackSort::Artist,
            sort_dir: SortDir::Asc,
            key_notation,
            covers,
            owner: None,
        };
        this.reload();
        this
    }

    pub fn titles(&self) -> Vec<String> {
        self.tracks.iter().map(Track::title).collect()
    }

    pub fn set_room(&mut self, room: Room) {
        self.room = room;
    }

    pub fn set_search(&mut self, search: impl Into<String>) {
        self.search = search.into();
    }

    pub fn set_key_notation(&mut self, notation: KeyNotation) {
        self.key_notation = notation;
    }

    pub fn sort_by(&self) -> TrackSort {
        self.sort_by
    }

    pub fn sort_dir(&self) -> SortDir {
        self.sort_dir
    }

    pub fn apply_sort(&mut self, sort: TrackSort, dir: SortDir) {
        self.sort_by = sort;
        self.sort_dir = dir;
        self.reload();
    }

    pub fn reload(&mut self) {
        let search = self.search.trim();
        let query = TrackQuery {
            search: (!search.is_empty()).then(|| search.to_string()),
            sort_by: Some(self.sort_by),
            sort_dir: self.sort_dir,
        };
        self.tracks = self
            .cache
            .for_view(self.room, query)
            .unwrap_or_default()
            .into_iter()
            .map(Track::from_record)
            .collect();
    }

    pub fn replace_record(&mut self, track: Track) {
        if let Some(existing) = self
            .tracks
            .iter_mut()
            .find(|row| row.path() == track.path())
        {
            *existing = track;
        }
    }

    pub fn set_owner(&mut self, owner: WeakEntity<LibraryApp>) {
        self.owner = Some(owner);
    }

    pub fn set_cache(
        &mut self,
        cache: Arc<IndexCache>,
        key_notation: KeyNotation,
        covers: CoverStore,
    ) {
        self.cache = cache;
        self.key_notation = key_notation;
        self.covers = covers;
        self.reload();
    }
}

fn columns() -> Vec<Column> {
    vec![
        Column::new("cover", "")
            .width(40.)
            .resizable(false)
            .movable(false),
        Column::new("title", "Title").width(160.).sortable(),
        Column::new("artist", "Artist").width(120.).sortable(),
        Column::new("album", "Album").width(120.).sortable(),
        Column::new("bpm", "BPM").width(56.).sortable().text_right(),
        Column::new("key", "Key").width(56.).sortable(),
        Column::new("time", "Time")
            .width(56.)
            .sortable()
            .text_right(),
        Column::new("quality", "Format/Quality")
            .width(110.)
            .sortable(),
    ]
}

fn sort_key(col: &Column) -> Option<TrackSort> {
    match col.key.as_ref() {
        "title" => Some(TrackSort::Title),
        "artist" => Some(TrackSort::Artist),
        "album" => Some(TrackSort::Album),
        "bpm" => Some(TrackSort::Bpm),
        "key" => Some(TrackSort::Key),
        "time" => Some(TrackSort::Duration),
        "quality" => Some(TrackSort::Format),
        _ => None,
    }
}

impl TableDelegate for TrackTableDelegate {
    fn columns_count(&self, _: &App) -> usize {
        self.columns.len()
    }

    fn rows_count(&self, _: &App) -> usize {
        self.tracks.len()
    }

    fn column(&self, col_ix: usize, _: &App) -> Column {
        self.columns[col_ix].clone()
    }

    fn render_th(
        &mut self,
        col_ix: usize,
        _: &mut Window,
        _: &mut Context<TableState<Self>>,
    ) -> impl IntoElement {
        let col = &self.columns[col_ix];
        let name = col.name.clone();
        div()
            .id(SharedString::from(format!("col-{}", col.key)))
            .test_support()
            .aria_label(name.clone())
            .child(name)
    }

    fn render_td(
        &mut self,
        row_ix: usize,
        col_ix: usize,
        _: &mut Window,
        cx: &mut Context<TableState<Self>>,
    ) -> impl IntoElement {
        let col = &self.columns[col_ix];
        let Some(track) = self.tracks.get(row_ix) else {
            return div().into_any_element();
        };
        if col.key.as_ref() == "cover" {
            let src = self.covers.peek(track.path()).flatten();
            return div()
                .id(SharedString::from(format!("cell-{row_ix}-cover")))
                .test_support()
                .aria_label("Cover")
                .flex()
                .items_center()
                .child(cover_element(
                    src.as_deref(),
                    32.0,
                    6.0,
                    track.initial(),
                    format!("cell-{row_ix}-cover"),
                    cx.theme().secondary,
                ))
                .into_any_element();
        }
        let text = track.cell(col.key.as_ref(), self.key_notation);
        let playing = false;
        let _ = (playing, cx);
        div()
            .id(SharedString::from(format!("cell-{row_ix}-{}", col.key)))
            .test_support()
            .aria_label(text.clone())
            .child(text)
            .into_any_element()
    }

    fn perform_sort(
        &mut self,
        col_ix: usize,
        sort: ColumnSort,
        _: &mut Window,
        _: &mut Context<TableState<Self>>,
    ) {
        match sort {
            ColumnSort::Default => {
                self.sort_by = TrackSort::Artist;
                self.sort_dir = SortDir::Asc;
            }
            ColumnSort::Ascending => {
                if let Some(key) = sort_key(&self.columns[col_ix]) {
                    self.sort_by = key;
                    self.sort_dir = SortDir::Asc;
                }
            }
            ColumnSort::Descending => {
                if let Some(key) = sort_key(&self.columns[col_ix]) {
                    self.sort_by = key;
                    self.sort_dir = SortDir::Desc;
                }
            }
        }
        self.reload();
    }

    fn move_column(
        &mut self,
        col_ix: usize,
        to_ix: usize,
        _: &mut Window,
        _: &mut Context<TableState<Self>>,
    ) {
        let col = self.columns.remove(col_ix);
        self.columns.insert(to_ix, col);
    }

    fn cell_text(&self, row_ix: usize, col_ix: usize, _: &App) -> String {
        let col = &self.columns[col_ix];
        self.tracks
            .get(row_ix)
            .map(|track| track.cell(col.key.as_ref(), self.key_notation))
            .unwrap_or_default()
    }

    fn context_menu(
        &mut self,
        row_ix: usize,
        menu: PopupMenu,
        window: &mut Window,
        cx: &mut Context<TableState<Self>>,
    ) -> PopupMenu {
        // Kit calls this while the table entity is being updated, and selecting
        // updates the table again, which GPUI rejects. Select after this update.
        if let Some(owner) = self.owner.clone() {
            window.defer(cx, move |window, cx| {
                let _ = owner.update(cx, |app, cx| {
                    app.select_index(row_ix, window, cx);
                });
            });
        }
        let Some(track) = self.tracks.get(row_ix) else {
            return menu;
        };
        let actions = actions_for_tracks(std::slice::from_ref(&track.record));
        let mut menu = menu;
        for action in actions {
            menu =
                menu.menu_with_disabled(action.label(), action.id.boxed_action(), !action.enabled);
        }
        menu
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tracks::Track;
    use muse_domain::{IndexCache, KeyNotation, SortDir, TrackSort};
    use std::sync::Arc;

    fn seed() -> TrackTableDelegate {
        let cache = IndexCache::memory().unwrap();
        for track in [
            Track::from_parts(
                "/charlie.flac",
                Some("Charlie".into()),
                Some("Cee".into()),
                None,
                Some(140.0),
                Some("Am".into()),
                1.0,
                "flac",
                44100,
                24,
                "flac",
            ),
            Track::from_parts(
                "/alpha.wav",
                Some("Alpha".into()),
                Some("Aye".into()),
                None,
                Some(120.0),
                Some("8A".into()),
                1.0,
                "wav",
                44100,
                16,
                "pcm",
            ),
            Track::from_parts(
                "/bravo.aiff",
                Some("Bravo".into()),
                Some("Bee".into()),
                None,
                Some(128.0),
                Some("F#m".into()),
                1.0,
                "aiff",
                44100,
                24,
                "pcm",
            ),
        ] {
            cache.upsert(&track.record).unwrap();
        }
        TrackTableDelegate::new(
            Arc::new(cache),
            KeyNotation::Camelot,
            CoverStore::new(std::env::temp_dir().join("muse-kit-table-covers")),
        )
    }

    #[test]
    fn key_sort_uses_camelot_order() {
        let mut table = seed();
        table.apply_sort(TrackSort::Key, SortDir::Desc);
        assert_eq!(
            table.titles(),
            vec!["Bravo".to_string(), "Alpha".into(), "Charlie".into()],
            "{:?}",
            table
                .tracks
                .iter()
                .map(|t| (t.title(), t.record.musical_key.clone()))
                .collect::<Vec<_>>()
        );
        table.apply_sort(TrackSort::Key, SortDir::Asc);
        assert_eq!(
            table.titles(),
            vec!["Alpha".to_string(), "Charlie".into(), "Bravo".into()]
        );
    }
}
