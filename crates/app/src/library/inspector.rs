use crate::cover_el::cover_element;
use crate::library::{room_label, LibraryApp};
use crate::space::HIT_TARGET;
use crate::track_actions::{bulk_trash_detail, bulk_trash_title, file_stem_name};
use crate::tracks::{format_source, track_artist_line, track_title, Track};
use gpui_kit::component::input::Input;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::{ActiveTheme as _, Disableable as _, Sizable as _};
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
            .overflow_y_scroll()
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
        let processed = record.processed;
        let on_dj = record.room == muse_domain::Room::Dj;
        let busy = self.busy;
        let tags_dirty = self.tags_dirty(record, cx);
        let trash_ask = self
            .trash_ask
            .as_ref()
            .filter(|paths| paths.iter().any(|path| path == track.path()));
        let tags = editable_tags(self, cx);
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
            .child(play)
            .child(section_card(
                cx,
                "Tags",
                "Written back to the file. Identity stays in this vault.",
                div()
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_end()
                            .gap_2()
                            .children(tags_dirty.then(|| {
                                div()
                                    .text_xs()
                                    .text_color(cx.theme().muted_foreground)
                                    .child("Unsaved")
                            }))
                            .child(
                                div()
                                    .id("save-tags")
                                    .test_support()
                                    .aria_label("Save tags")
                                    .h(px(HIT_TARGET))
                                    .px_3()
                                    .rounded(px(10.))
                                    .bg(cx.theme().blue)
                                    .text_color(cx.theme().background)
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .when(!busy, |this| {
                                        this.cursor_pointer().on_click(cx.listener(
                                            |this, _, window, cx| {
                                                cx.stop_propagation();
                                                this.save_selected_tags(window, cx);
                                            },
                                        ))
                                    })
                                    .child("Save tags"),
                            ),
                    )
                    .child(tags)
                    .children(self.schema.iter().map(|field| {
                        let input = self.inspector_schema.get(&field.key);
                        labeled_field(
                            &field.label,
                            input
                                .map(|input| {
                                    Input::new(input)
                                        .id(SharedString::from(format!("inspector-field-{}", field.key)))
                                        .into_any_element()
                                })
                                .unwrap_or_else(|| div().into_any_element()),
                        )
                    }))
                    .child(labeled_field(
                        "Cover file",
                        Input::new(&self.inspector_cover).id("inspector-cover-path"),
                    ))
                    .child(
                        div()
                            .id("inspector-cover-browse")
                            .test_support()
                            .aria_label("Browse")
                            .h(px(HIT_TARGET))
                            .px_3()
                            .rounded(px(10.))
                            .bg(cx.theme().secondary)
                            .flex()
                            .items_center()
                            .justify_center()
                            .when(!busy, |this| {
                                this.cursor_pointer().on_click(cx.listener(|this, _, window, cx| {
                                    cx.stop_propagation();
                                    this.browse_cover(window, cx);
                                }))
                            })
                            .child("Browse"),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(cx.theme().muted_foreground)
                            .child("Browse or type a path. Muse does not write BPM or key back to the file."),
                    ),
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
                "Play this file or move it to the next room.",
                div()
                    .flex()
                    .flex_col()
                    .gap_2()
                    .when(!processed, |this| {
                        this.child(
                            div()
                                .id("inspector-process")
                                .test_support()
                                .aria_label("Mark processed")
                                .h(px(HIT_TARGET))
                                .px_3()
                                .rounded(px(10.))
                                .bg(cx.theme().secondary)
                                .flex()
                                .items_center()
                                .justify_center()
                                .when(playable && !busy, |this| {
                                    this.cursor_pointer().on_click(cx.listener(
                                        |this, _, window, cx| {
                                            cx.stop_propagation();
                                            this.run_write_action(
                                                crate::track_actions::TrackActionId::Process,
                                                window,
                                                cx,
                                            );
                                        },
                                    ))
                                })
                                .child("Mark processed"),
                        )
                    })
                    .when(processed, |this| {
                        this.child(
                            Switch::new("inspector-dj")
                                .label("DJ library")
                                .checked(on_dj)
                                .disabled(busy)
                                .color(cx.theme().blue)
                                .on_change(cx.listener(move |this, checked, window, cx| {
                                    this.run_write_action(
                                        if *checked {
                                            crate::track_actions::TrackActionId::DjOn
                                        } else {
                                            crate::track_actions::TrackActionId::DjOff
                                        },
                                        window,
                                        cx,
                                    );
                                })),
                        )
                    }),
            ))
            .child(section_card(
                cx,
                if let Some(paths) = trash_ask {
                    bulk_trash_title(paths.len(), Some(&file_stem_name(track.path())))
                } else {
                    "Move to Trash".into()
                },
                if trash_ask.is_some() {
                    bulk_trash_detail(trash_ask.map(|paths| paths.len()).unwrap_or(1)).to_string()
                } else {
                    "For a file you judge unplayable. It goes to the Trash after you confirm — Muse never deletes it permanently.".into()
                },
                if trash_ask.is_some() {
                    div()
                        .flex()
                        .gap_2()
                        .child(
                            div()
                                .id("inspector-trash-keep")
                                .test_support()
                                .aria_label("Keep file")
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
                                    this.cancel_trash(cx);
                                }))
                                .child("Keep file"),
                        )
                        .child(
                            div()
                                .id("inspector-trash-confirm")
                                .test_support()
                                .aria_label("Move to Trash")
                                .h(px(HIT_TARGET))
                                .px_3()
                                .flex_1()
                                .rounded(px(10.))
                                .bg(cx.theme().danger)
                                .text_color(cx.theme().background)
                                .flex()
                                .items_center()
                                .justify_center()
                                .when(!busy, |this| {
                                    this.cursor_pointer().on_click(cx.listener(
                                        |this, _, window, cx| {
                                            cx.stop_propagation();
                                            this.confirm_trash(window, cx);
                                        },
                                    ))
                                })
                                .child("Move to Trash"),
                        )
                        .into_any_element()
                } else {
                    div()
                        .id("inspector-trash")
                        .test_support()
                        .aria_label("Move to Trash…")
                        .h(px(HIT_TARGET))
                        .px_3()
                        .rounded(px(10.))
                        .bg(cx.theme().danger)
                        .text_color(cx.theme().background)
                        .flex()
                        .items_center()
                        .justify_center()
                        .when(!busy, |this| {
                            this.cursor_pointer().on_click(cx.listener(|this, _, window, cx| {
                                cx.stop_propagation();
                                this.ask_trash_selected(window, cx);
                            }))
                        })
                        .child("Move to Trash…")
                        .into_any_element()
                },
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
    title: impl Into<String>,
    caption: impl Into<String>,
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
                .child(SharedString::from(title.into())),
        )
        .child(
            div()
                .text_xs()
                .text_color(cx.theme().muted_foreground)
                .child(SharedString::from(caption.into())),
        )
        .child(body)
}

fn editable_tags(app: &LibraryApp, _cx: &mut Context<LibraryApp>) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap_2()
        .child(labeled_field(
            "Title",
            Input::new(&app.inspector_title)
                .id("inspector-tag-title")
                .small(),
        ))
        .child(labeled_field(
            "Artist",
            Input::new(&app.inspector_artist)
                .id("inspector-tag-artist")
                .small(),
        ))
        .child(labeled_field(
            "Album artist",
            Input::new(&app.inspector_album_artist)
                .id("inspector-tag-album-artist")
                .small(),
        ))
        .child(labeled_field(
            "Album",
            Input::new(&app.inspector_album)
                .id("inspector-tag-album")
                .small(),
        ))
        .child(labeled_field(
            "Date",
            Input::new(&app.inspector_date)
                .id("inspector-tag-date")
                .small(),
        ))
        .child(labeled_field(
            "Track number",
            Input::new(&app.inspector_track_number)
                .id("inspector-tag-track-number")
                .small(),
        ))
        .child(labeled_field(
            "Genres",
            Input::new(&app.inspector_genres)
                .id("inspector-tag-genres")
                .small(),
        ))
        .child(labeled_field(
            "Remixer",
            Input::new(&app.inspector_remixer)
                .id("inspector-tag-remixer")
                .small(),
        ))
        .child(labeled_field(
            "Label",
            Input::new(&app.inspector_label)
                .id("inspector-tag-label")
                .small(),
        ))
}
