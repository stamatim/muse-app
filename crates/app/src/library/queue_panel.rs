use gpui_kit::component::ActiveTheme as _;
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, Context, FontWeight, InteractiveElement as _, IntoElement, ParentElement as _,
    SharedString, StatefulInteractiveElement as _, Styled as _, TestSupportExt as _,
};

use crate::library::LibraryApp;
use crate::queue::upcoming;
use crate::space::{GAP_SM, GAP_XS, HIT_TARGET, RADIUS_MD};
use crate::tracks::{track_artist_line, track_title};

impl LibraryApp {
    pub(crate) fn render_queue_panel(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let upcoming = upcoming(&self.queue);
        let now_path = self.now_playing_path();
        let now = now_path
            .as_deref()
            .and_then(|path| self.lookup_track(path, cx));
        let title = now
            .as_ref()
            .map(|track| track_title(&track.record))
            .or_else(|| {
                now_path
                    .as_deref()
                    .and_then(|path| path.rsplit('/').next().map(ToOwned::to_owned))
            })
            .unwrap_or_else(|| "Nothing playing".into());
        let artist = now
            .as_ref()
            .map(|track| track_artist_line(&track.record))
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| {
                if now_path.is_some() {
                    "Unknown artist".into()
                } else {
                    String::new()
                }
            });
        let count = upcoming.len();

        div()
            .id("queue-panel")
            .test_support()
            .aria_label("Play queue")
            .flex()
            .flex_col()
            .gap(px(GAP_SM))
            .p(px(GAP_SM + GAP_XS))
            .rounded(px(16.))
            .bg(cx.theme().popover)
            .border_1()
            .border_color(cx.theme().border)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(GAP_SM))
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_xs()
                            .child("Now playing"),
                    )
                    .child(div().flex_1())
                    .when(count > 0, |this| {
                        this.child(self.queue_hit("queue-clear", "Clear", "Clear", cx, |this, window, cx| {
                            this.clear_queue(window, cx);
                        }))
                    }),
            )
            .child(
                div()
                    .id("queue-now-title")
                    .test_support()
                    .aria_label(title.clone())
                    .font_weight(FontWeight::MEDIUM)
                    .child(title),
            )
            .children((!artist.is_empty()).then(|| {
                div()
                    .id("queue-now-artist")
                    .test_support()
                    .text_xs()
                    .text_color(cx.theme().muted_foreground)
                    .child(artist)
            }))
            .child(
                div()
                    .pt(px(GAP_SM))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_xs()
                    .child(if count > 0 {
                        SharedString::from(format!("Next up · {count}"))
                    } else {
                        SharedString::from("Next up")
                    }),
            )
            .child(if upcoming.is_empty() {
                div()
                    .id("queue-empty")
                    .test_support()
                    .text_xs()
                    .text_color(cx.theme().muted_foreground)
                    .child("The rest of this list plays after the current track. Play Next and Add to Queue land here.")
                    .into_any_element()
            } else {
                div()
                    .id("queue-list")
                    .test_support()
                    .flex()
                    .flex_col()
                    .gap(px(GAP_XS))
                    .max_h(px(240.))
                    .overflow_y_scroll()
                    .children(upcoming.into_iter().enumerate().map(|(index, path)| {
                        self.render_queue_item(index, path, count, cx)
                    }))
                    .into_any_element()
            })
    }

    fn render_queue_item(
        &self,
        index: usize,
        path: String,
        count: usize,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let track = self.lookup_track(&path, cx);
        let title = track
            .as_ref()
            .map(|track| track_title(&track.record))
            .unwrap_or_else(|| path.rsplit('/').next().unwrap_or(path.as_str()).to_string());
        let artist = track
            .as_ref()
            .map(|track| track_artist_line(&track.record))
            .unwrap_or_default();
        let last = index + 1 == count;
        div()
            .id(SharedString::from(format!("queue-item-{index}")))
            .test_support()
            .aria_label(title.clone())
            .h(px(HIT_TARGET))
            .min_h(px(HIT_TARGET))
            .px(px(GAP_SM))
            .rounded(px(RADIUS_MD))
            .bg(cx.theme().secondary)
            .flex()
            .items_center()
            .gap(px(GAP_XS))
            .child(
                div()
                    .id(SharedString::from(format!("queue-play-{index}")))
                    .test_support()
                    .aria_label(format!("Play {title}"))
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .flex()
                    .flex_col()
                    .justify_center()
                    .cursor_pointer()
                    .on_click(cx.listener(move |this, _, window, cx| {
                        cx.stop_propagation();
                        this.jump_queued_index(index, window, cx);
                    }))
                    .child(
                        div()
                            .font_weight(FontWeight::MEDIUM)
                            .text_sm()
                            .child(title.clone()),
                    )
                    .children((!artist.is_empty()).then(|| {
                        div()
                            .text_xs()
                            .text_color(cx.theme().muted_foreground)
                            .child(artist)
                    })),
            )
            .child(self.queue_index_hit(
                format!("queue-up-{index}"),
                format!("Move up {}", index + 1),
                "↑",
                index == 0,
                cx,
                move |this, window, cx| this.move_queue_item(index, -1, window, cx),
            ))
            .child(self.queue_index_hit(
                format!("queue-down-{index}"),
                format!("Move down {}", index + 1),
                "↓",
                last,
                cx,
                move |this, window, cx| this.move_queue_item(index, 1, window, cx),
            ))
            .child(self.queue_index_hit(
                format!("queue-remove-{index}"),
                format!("Remove {}", index + 1),
                "×",
                false,
                cx,
                move |this, window, cx| this.remove_queue_item(index, window, cx),
            ))
    }

    fn queue_hit(
        &self,
        id: &'static str,
        label: &'static str,
        glyph: &'static str,
        cx: &mut Context<Self>,
        on_click: impl Fn(&mut Self, &mut gpui_kit::Window, &mut Context<Self>) + 'static,
    ) -> impl IntoElement {
        div()
            .id(id)
            .test_support()
            .aria_label(label)
            .h(px(HIT_TARGET))
            .px_3()
            .rounded(px(RADIUS_MD))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .on_click(cx.listener(move |this, _, window, cx| {
                cx.stop_propagation();
                on_click(this, window, cx);
            }))
            .child(glyph)
    }

    fn queue_index_hit(
        &self,
        id: String,
        label: String,
        glyph: &'static str,
        disabled: bool,
        cx: &mut Context<Self>,
        on_click: impl Fn(&mut Self, &mut gpui_kit::Window, &mut Context<Self>) + 'static,
    ) -> impl IntoElement {
        div()
            .id(SharedString::from(id))
            .test_support()
            .aria_label(label)
            .w(px(HIT_TARGET))
            .h(px(HIT_TARGET))
            .rounded(px(RADIUS_MD))
            .flex()
            .items_center()
            .justify_center()
            .when(!disabled, |this| {
                this.cursor_pointer()
                    .on_click(cx.listener(move |this, _, window, cx| {
                        cx.stop_propagation();
                        on_click(this, window, cx);
                    }))
            })
            .when(disabled, |this| {
                this.text_color(cx.theme().muted_foreground)
            })
            .child(glyph)
    }
}
