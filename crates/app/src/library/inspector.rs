use crate::cover_el::cover_element;
use crate::library::{room_label, LibraryApp};
use crate::space::HIT_TARGET;
use crate::tracks::{format_source, track_artist_line, track_title, Track};
use gpui_kit::component::input::Input;
use gpui_kit::component::ActiveTheme as _;
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, Context, FontWeight, InteractiveElement as _, IntoElement, ParentElement as _,
    SharedString, StatefulInteractiveElement as _, Styled as _, TestSupportExt as _,
};

impl LibraryApp {
    pub(crate) fn render_inspector(&self, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.inspector_open {
            return div().id("inspector-closed").test_support();
        }
        let selected = self.selected_path.as_deref().and_then(|path| {
            self.table
                .read(cx)
                .delegate()
                .tracks
                .iter()
                .find(|track| track.path() == path)
                .cloned()
        });
        div()
            .id("inspector")
            .test_support()
            .w(px(280.))
            .h_full()
            .flex()
            .flex_col()
            .border_l_1()
            .border_color(cx.theme().sidebar_border)
            .bg(cx.theme().sidebar)
            .px_4()
            .py_4()
            .gap_3()
            .child(match selected {
                Some(track) => self.render_inspector_track(&track, cx).into_any_element(),
                None => div()
                    .id("inspector-empty")
                    .test_support()
                    .aria_label("No track selected")
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("No track selected"),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(cx.theme().muted_foreground)
                            .child(
                                "Click a row, or use the arrows. Inspector follows the last click.",
                            ),
                    )
                    .into_any_element(),
            })
    }

    fn render_inspector_track(&self, track: &Track, cx: &mut Context<Self>) -> impl IntoElement {
        let record = &track.record;
        let title = track_title(record);
        let artist = track_artist_line(record);
        let source = format_source(record.source.as_deref());
        let quality = track.quality_label();
        let notation_label = if self.key_notation == muse_domain::KeyNotation::Musical {
            "Key"
        } else {
            "Key (Camelot)"
        };
        let identity = record.identity.chars().take(16).collect::<String>();
        let playable = record.playable;
        let tags = readonly_tags(cx, record);
        let play = div()
            .flex()
            .flex_col()
            .gap_2()
            .child(
                div()
                    .id("inspector-play")
                    .test_support()
                    .aria_label(if playable { "Play" } else { "Unplayable" })
                    .h(px(HIT_TARGET))
                    .px_3()
                    .rounded(px(10.))
                    .bg(cx.theme().secondary)
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(playable, |this| {
                        this.cursor_pointer()
                            .on_click(cx.listener(|this, _, window, cx| {
                                cx.stop_propagation();
                                this.play_selected(window, cx);
                            }))
                    })
                    .child(if playable { "Play" } else { "Unplayable" }),
            )
            .when(playable, |this| {
                this.child(
                    div()
                        .flex()
                        .gap_2()
                        .child(
                            div()
                                .id("inspector-play-next")
                                .test_support()
                                .aria_label("Play next")
                                .h(px(HIT_TARGET))
                                .px_3()
                                .flex_1()
                                .rounded(px(10.))
                                .bg(cx.theme().secondary)
                                .flex()
                                .items_center()
                                .justify_center()
                                .cursor_pointer()
                                .on_click(cx.listener(|this, _, window, cx| {
                                    cx.stop_propagation();
                                    if let Some(path) = this.selected_path.clone() {
                                        this.play_next_paths(vec![path], window, cx);
                                    }
                                }))
                                .child("Play next"),
                        )
                        .child(
                            div()
                                .id("inspector-add-queue")
                                .test_support()
                                .aria_label("Add to queue")
                                .h(px(HIT_TARGET))
                                .px_3()
                                .flex_1()
                                .rounded(px(10.))
                                .bg(cx.theme().secondary)
                                .flex()
                                .items_center()
                                .justify_center()
                                .cursor_pointer()
                                .on_click(cx.listener(|this, _, _, cx| {
                                    cx.stop_propagation();
                                    if let Some(path) = this.selected_path.clone() {
                                        this.add_to_queue(vec![path], cx);
                                    }
                                }))
                                .child("Add to queue"),
                        ),
                )
            });

        div()
            .flex()
            .flex_col()
            .gap_3()
            .child(
                div()
                    .id("inspector-cover")
                    .test_support()
                    .child(cover_element(
                        self.cover_src(Some(track.path())).as_deref(),
                        96.0,
                        16.0,
                        track.initial(),
                        "inspector-cover",
                        cx.theme().secondary,
                    )),
            )
            .child(
                div()
                    .id("inspector-title")
                    .test_support()
                    .aria_label(title.clone())
                    .text_lg()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(title),
            )
            .children((!artist.is_empty()).then(|| {
                div()
                    .id("inspector-artist")
                    .test_support()
                    .aria_label(artist.clone())
                    .text_sm()
                    .text_color(cx.theme().muted_foreground)
                    .child(artist)
            }))
            .child(
                div()
                    .flex()
                    .gap_2()
                    .text_xs()
                    .text_color(cx.theme().muted_foreground)
                    .children((!source.is_empty()).then(|| div().child(source)))
                    .children(
                        (!record.format.is_empty())
                            .then(|| div().child(record.format.to_uppercase())),
                    )
                    .children((!quality.is_empty()).then(|| div().child(quality)))
                    .child(div().child(room_label(record.room))),
            )
            .child(section_card(
                cx,
                "Tags",
                "Read-only here. Tag write-back is not in this Kit build.",
                tags,
            ))
            .child(
                section_card(
                    cx,
                    "BPM & key",
                    "Saved in this vault. Muse does not write these back to the file.",
                    div()
                        .flex()
                        .flex_col()
                        .gap_2()
                        .child(labeled_field(
                            "BPM",
                            Input::new(&self.inspector_bpm).id("inspector-bpm"),
                        ))
                        .child(labeled_field(
                            notation_label,
                            Input::new(&self.inspector_key).id("inspector-key"),
                        )),
                ),
            )
            .child(section_card(
                cx,
                "Playback",
                "Play lives on the player bar. Mark processed, DJ, and Trash are not in this Kit build.",
                play,
            ))
            .child(
                div()
                    .id("inspector-identity")
                    .test_support()
                    .text_xs()
                    .font_family("Menlo")
                    .text_color(cx.theme().muted_foreground)
                    .child(format!("Identity · {identity}")),
            )
    }
}

fn labeled_field(label: &str, field: impl IntoElement) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap_1()
        .child(div().text_xs().child(SharedString::from(label.to_string())))
        .child(field)
}

fn section_card(
    cx: &mut Context<LibraryApp>,
    title: &str,
    caption: &str,
    body: impl IntoElement,
) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap_2()
        .p_3()
        .rounded(px(10.))
        .bg(cx.theme().background)
        .border_1()
        .border_color(cx.theme().border)
        .child(
            div()
                .font_weight(FontWeight::MEDIUM)
                .child(SharedString::from(title.to_string())),
        )
        .child(
            div()
                .text_xs()
                .text_color(cx.theme().muted_foreground)
                .child(SharedString::from(caption.to_string())),
        )
        .child(body)
}

fn readonly_tags(
    cx: &mut Context<LibraryApp>,
    record: &muse_domain::TrackRecord,
) -> impl IntoElement {
    let muted = cx.theme().muted_foreground;
    let rows = [
        ("Title", record.title.clone().unwrap_or_default()),
        ("Artist", record.artist.clone().unwrap_or_default()),
        (
            "Album artist",
            record.album_artist.clone().unwrap_or_default(),
        ),
        ("Album", record.album.clone().unwrap_or_default()),
        ("Date", record.date.clone().unwrap_or_default()),
        (
            "Track number",
            record.track_number.clone().unwrap_or_default(),
        ),
        ("Genres", record.genres.clone().unwrap_or_default()),
        ("Remixer", record.remixer.clone().unwrap_or_default()),
        ("Label", record.label.clone().unwrap_or_default()),
    ];
    div()
        .flex()
        .flex_col()
        .gap_1()
        .children(rows.into_iter().map(move |(label, value)| {
            let shown = if value.trim().is_empty() {
                "—".to_string()
            } else {
                value
            };
            div()
                .flex()
                .justify_between()
                .gap_2()
                .text_xs()
                .child(div().text_color(muted).child(label))
                .child(div().child(shown))
        }))
}
