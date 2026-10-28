//! Sidebar stub + virtualized track table.

use gpui_kit::component::sidebar::{
    Sidebar, SidebarGroup, SidebarHeader, SidebarMenu, SidebarMenuItem,
};
use gpui_kit::component::table::{Column, ColumnSort, DataTable, TableDelegate, TableState};
use gpui_kit::component::{ActiveTheme as _, Sizable as _};
use gpui_kit::{
    div, px, App, AppContext as _, Context, Entity, FontWeight, InteractiveElement as _,
    IntoElement, ParentElement as _, Render, SharedString, StatefulInteractiveElement as _,
    Styled as _, TestSupportExt as _, Window,
};

use crate::tracks::Track;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Room {
    Inbox,
    Collection,
    Dj,
    Cold,
}

impl Room {
    fn label(self) -> &'static str {
        match self {
            Self::Inbox => "Inbox",
            Self::Collection => "Collection",
            Self::Dj => "DJ library",
            Self::Cold => "Cold storage",
        }
    }
}

const ROOMS: [Room; 4] = [Room::Inbox, Room::Collection, Room::Dj, Room::Cold];

pub struct TrackTableDelegate {
    pub tracks: Vec<Track>,
    columns: Vec<Column>,
}

impl TrackTableDelegate {
    pub fn new(tracks: Vec<Track>) -> Self {
        Self {
            tracks,
            columns: columns(),
        }
    }

    pub fn titles(&self) -> Vec<String> {
        self.tracks
            .iter()
            .map(|track| track.title.clone())
            .collect()
    }
}

fn columns() -> Vec<Column> {
    vec![
        Column::new("title", "Title").width(220.).sortable(),
        Column::new("artist", "Artist").width(160.).sortable(),
        Column::new("album", "Album").width(160.).sortable(),
        Column::new("bpm", "BPM").width(72.).sortable().text_right(),
        Column::new("key", "Key").width(72.).sortable(),
        Column::new("time", "Time")
            .width(72.)
            .sortable()
            .text_right(),
        Column::new("quality", "Format/Quality")
            .width(140.)
            .sortable(),
    ]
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
        _: &mut Context<TableState<Self>>,
    ) -> impl IntoElement {
        let col = &self.columns[col_ix];
        let text = self.tracks[row_ix].cell(col.key.as_ref());
        div()
            .id(SharedString::from(format!("cell-{row_ix}-{}", col.key)))
            .test_support()
            .aria_label(text.clone())
            .child(text)
    }

    fn perform_sort(
        &mut self,
        col_ix: usize,
        sort: ColumnSort,
        _: &mut Window,
        _: &mut Context<TableState<Self>>,
    ) {
        let key = self.columns[col_ix].key.to_string();
        match sort {
            ColumnSort::Ascending => self.tracks.sort_by(|a, b| a.cmp_by(b, &key)),
            ColumnSort::Descending => self.tracks.sort_by(|a, b| b.cmp_by(a, &key)),
            ColumnSort::Default => self
                .tracks
                .sort_by(|a, b| a.cmp_by(b, "artist").then_with(|| a.cmp_by(b, "title"))),
        }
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
        self.tracks[row_ix].cell(col.key.as_ref())
    }
}

pub struct LibraryApp {
    table: Entity<TableState<TrackTableDelegate>>,
    room: Room,
    vault_label: SharedString,
    status: SharedString,
    open_error: Option<SharedString>,
}

impl LibraryApp {
    pub fn new(
        tracks: Vec<Track>,
        vault_label: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self::open(tracks, vault_label, None, window, cx)
    }

    pub fn with_open_error(
        tracks: Vec<Track>,
        vault_label: impl Into<SharedString>,
        error: impl Into<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self::open(tracks, vault_label, Some(error.into()), window, cx)
    }

    fn open(
        tracks: Vec<Track>,
        vault_label: impl Into<SharedString>,
        open_error: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let count = tracks.len();
        let table = cx.new(|cx| {
            TableState::new(TrackTableDelegate::new(tracks), window, cx)
                .row_selectable(true)
                .col_selectable(false)
                .cell_selectable(false)
                .col_resizable(true)
                .sortable(true)
        });
        let status = match &open_error {
            Some(error) => SharedString::from(error.clone()),
            None => SharedString::from(format!("{count} tracks · read only")),
        };
        Self {
            table,
            room: Room::Collection,
            vault_label: vault_label.into(),
            status,
            open_error: open_error.map(SharedString::from),
        }
    }

    pub fn table(&self) -> Entity<TableState<TrackTableDelegate>> {
        self.table.clone()
    }

    pub fn titles(&self, cx: &App) -> Vec<String> {
        self.table.read(cx).delegate().titles()
    }

    pub fn selected_row(&self, cx: &App) -> Option<usize> {
        self.table.read(cx).selected_row()
    }

    pub fn room(&self) -> Room {
        self.room
    }
}

impl Render for LibraryApp {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = cx.theme();
        div()
            .id("muse-kit")
            .test_support()
            .aria_label("Muse Kit")
            .flex()
            .flex_col()
            .size_full()
            .bg(theme.background)
            .text_color(theme.foreground)
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_h_0()
                    .child(self.render_sidebar(cx))
                    .child(self.render_main(cx)),
            )
            .child(self.render_status(cx))
    }
}

impl LibraryApp {
    fn render_sidebar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let room = self.room;
        Sidebar::new("library-nav")
            .w(px(232.))
            .header(
                SidebarHeader::new().child(
                    div()
                        .flex()
                        .flex_col()
                        .gap_1()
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
                                .text_xs()
                                .text_color(cx.theme().muted_foreground)
                                .child("Kit spike · read only"),
                        ),
                ),
            )
            .child(
                SidebarGroup::new("Library").child(SidebarMenu::new().children(
                    ROOMS.into_iter().map(|entry| {
                        SidebarMenuItem::new(entry.label())
                            .active(entry == room)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.room = entry;
                                cx.notify();
                            }))
                    }),
                )),
            )
    }

    fn render_main(&self, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .child(
                div()
                    .id("library-heading")
                    .test_support()
                    .aria_label("Collection")
                    .px_4()
                    .py_3()
                    .border_b_1()
                    .border_color(cx.theme().border)
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_lg()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child("Collection"),
                            )
                            .child(
                                div()
                                    .id("vault-path")
                                    .test_support()
                                    .aria_label(self.vault_label.clone())
                                    .text_xs()
                                    .text_color(cx.theme().muted_foreground)
                                    .child(self.vault_label.clone()),
                            ),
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
