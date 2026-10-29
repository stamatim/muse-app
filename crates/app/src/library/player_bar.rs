use std::sync::Arc;

use gpui_kit::component::slider::Slider;
use gpui_kit::component::ActiveTheme as _;
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, AppContext as _, Context, FontWeight, InteractiveElement as _, IntoElement,
    ParentElement as _, StatefulInteractiveElement as _, Styled as _, TestSupportExt as _, Window,
};

use crate::library::LibraryApp;
use crate::playback::{
    cycle_speed, format_playhead, format_speed, play_button_state, remaining_label,
    PlayButtonState, PLAYER_CONTROL, PLAYER_PLAY,
};
use crate::tracks::{track_artist_line, track_title, Track};

impl LibraryApp {
    pub(crate) fn render_player(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let path = self.player_path();
        let loaded = path.is_some();
        let playing = self.player_snap.playing;
        let can_start = self.selected_path.is_some() || loaded;
        let state = play_button_state(loaded, playing, can_start);
        let track = path.as_deref().and_then(|path| {
            self.table
                .read(cx)
                .delegate()
                .tracks
                .iter()
                .find(|track| track.path() == path)
                .cloned()
        });
        let title = track
            .as_ref()
            .map(|track| track_title(&track.record))
            .or_else(|| {
                path.as_ref()
                    .and_then(|path| path.rsplit('/').next())
                    .map(ToOwned::to_owned)
            })
            .unwrap_or_else(|| "Nothing playing".into());
        let artist = track
            .as_ref()
            .map(|track| track_artist_line(&track.record))
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| {
                if loaded {
                    "Unknown artist".into()
                } else {
                    "Nothing playing".into()
                }
            });
        let duration = if self.player_snap.duration_secs > 0.0 {
            self.player_snap.duration_secs
        } else {
            track
                .as_ref()
                .map(|track| track.record.duration_secs)
                .unwrap_or(0.0)
        };
        let elapsed = format_playhead(self.player_snap.position_secs);
        let remain = remaining_label(self.player_snap.position_secs, duration);
        let speed = format_speed(self.speed);
        let initial = track
            .as_ref()
            .map(Track::initial)
            .unwrap_or_else(|| "·".into());

        div()
            .id("player-bar")
            .test_support()
            .aria_label("Playback")
            .px_4()
            .py_2()
            .border_t_1()
            .border_color(cx.theme().border)
            .bg(cx.theme().background)
            .child(
                div()
                    .h(px(76.))
                    .px_4()
                    .rounded(px(16.))
                    .bg(cx.theme().status_bar)
                    .border_1()
                    .border_color(cx.theme().border)
                    .flex()
                    .items_center()
                    .gap_3()
                    .child(
                        div()
                            .id("player-art")
                            .test_support()
                            .w(px(PLAYER_CONTROL))
                            .h(px(PLAYER_CONTROL))
                            .rounded(px(10.))
                            .bg(cx.theme().secondary)
                            .flex()
                            .items_center()
                            .justify_center()
                            .font_weight(FontWeight::MEDIUM)
                            .child(initial),
                    )
                    .child(
                        div()
                            .id("now-playing-title")
                            .test_support()
                            .aria_label(title.clone())
                            .w(px(168.))
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .font_weight(FontWeight::MEDIUM)
                                    .text_sm()
                                    .overflow_hidden()
                                    .child(title),
                            )
                            .child(
                                div()
                                    .id("now-playing-artist")
                                    .test_support()
                                    .text_xs()
                                    .text_color(cx.theme().muted_foreground)
                                    .child(artist),
                            ),
                    )
                    .child(self.transport_hit("prev", "Previous", "⏮", cx, -1))
                    .child(self.render_play_button(state, cx))
                    .child(self.transport_hit("next", "Next", "⏭", cx, 1))
                    .child(
                        div()
                            .id("elapsed")
                            .test_support()
                            .aria_label(elapsed.clone())
                            .w(px(40.))
                            .text_xs()
                            .font_family("Menlo")
                            .child(elapsed),
                    )
                    .child(
                        div()
                            .id("scrubber")
                            .test_support()
                            .flex_1()
                            .h(px(40.))
                            .flex()
                            .items_center()
                            .child(Slider::new(&self.seek)),
                    )
                    .child(
                        div()
                            .id("remaining")
                            .test_support()
                            .aria_label(remain.clone())
                            .w(px(48.))
                            .text_xs()
                            .font_family("Menlo")
                            .child(remain),
                    )
                    .child(
                        div()
                            .id("volume")
                            .test_support()
                            .aria_label(if self.muted { "Unmute" } else { "Mute" })
                            .w(px(PLAYER_CONTROL))
                            .h(px(PLAYER_CONTROL))
                            .rounded(px(10.))
                            .flex()
                            .items_center()
                            .justify_center()
                            .cursor_pointer()
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.toggle_mute(window, cx);
                            }))
                            .child(if self.muted { "×" } else { "♪" }),
                    )
                    .child(
                        div()
                            .id("volume-slider")
                            .test_support()
                            .w(px(88.))
                            .h(px(40.))
                            .flex()
                            .items_center()
                            .child(Slider::new(&self.volume)),
                    )
                    .child(
                        div()
                            .id("speed")
                            .test_support()
                            .aria_label(speed.clone())
                            .min_w(px(40.))
                            .h(px(40.))
                            .px_2()
                            .rounded(px(10.))
                            .bg(cx.theme().secondary)
                            .flex()
                            .items_center()
                            .justify_center()
                            .cursor_pointer()
                            .on_click(cx.listener(|this, _, _, cx| {
                                let next = cycle_speed(this.speed);
                                this.apply_speed(next);
                                cx.notify();
                            }))
                            .child(speed),
                    ),
            )
    }

    fn transport_hit(
        &self,
        id: &'static str,
        label: &'static str,
        glyph: &'static str,
        cx: &mut Context<Self>,
        delta: i32,
    ) -> impl IntoElement {
        div()
            .id(id)
            .test_support()
            .aria_label(label)
            .w(px(PLAYER_CONTROL))
            .h(px(PLAYER_CONTROL))
            .rounded(px(10.))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .on_click(cx.listener(move |this, _, window, cx| {
                this.play_adjacent(delta, window, cx);
            }))
            .child(glyph)
    }

    fn render_play_button(
        &self,
        state: PlayButtonState,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let live = matches!(state, PlayButtonState::Ready | PlayButtonState::Playing);
        let label = match state {
            PlayButtonState::Playing => "Pause",
            _ => "Play",
        };
        let glyph = if state == PlayButtonState::Playing {
            "❚❚"
        } else {
            "▶"
        };
        div()
            .id("play-button")
            .test_support()
            .aria_label(label)
            .w(px(PLAYER_PLAY))
            .h(px(PLAYER_PLAY))
            .rounded_full()
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .when(live, |this| {
                this.bg(cx.theme().primary)
                    .text_color(cx.theme().primary_foreground)
            })
            .when(!live, |this| {
                this.border_1()
                    .border_color(cx.theme().border)
                    .text_color(cx.theme().muted_foreground)
            })
            .on_click(cx.listener(|this, _, window, cx| this.toggle_play(window, cx)))
            .child(glyph)
    }

    pub fn toggle_play(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(player) = &self.player {
            if self.player_snap.playing {
                player.pause();
                self.player_snap = player.snapshot();
                cx.notify();
                return;
            }
            if self.player_snap.path.is_some() {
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
                return;
            }
        }
        self.play_selected(window, cx);
    }

    pub fn play_selected(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(path) = self.selected_path.clone() {
            self.play_path(path, window, cx);
        }
    }

    pub fn play_adjacent(&mut self, delta: i32, window: &mut Window, cx: &mut Context<Self>) {
        let current = self.player_path();
        let playable: Vec<String> = self
            .table
            .read(cx)
            .delegate()
            .tracks
            .iter()
            .filter(|track| track.record.playable)
            .map(|track| track.path().to_string())
            .collect();
        if playable.is_empty() {
            return;
        }
        let index = current
            .as_deref()
            .and_then(|path| playable.iter().position(|item| item == path))
            .or_else(|| {
                self.selected_path
                    .as_deref()
                    .and_then(|path| playable.iter().position(|item| item == path))
            })
            .unwrap_or(0);
        let next = if delta < 0 {
            if index == 0 {
                playable.len() - 1
            } else {
                index - 1
            }
        } else {
            (index + 1) % playable.len()
        };
        let path = playable[next].clone();
        self.play_path(path, window, cx);
    }

    fn play_path(&mut self, path: String, _window: &mut Window, cx: &mut Context<Self>) {
        let Some(player) = self.player.clone() else {
            self.status = "No player".into();
            cx.notify();
            return;
        };
        self.load_generation = self.load_generation.wrapping_add(1);
        let gen = self.load_generation;
        self.player_pending = Some(path.clone());
        cx.notify();
        let worker = Arc::clone(&player);
        self._load = Some(cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move {
                    worker.load(&path)?;
                    worker.play()?;
                    Ok::<_, muse_player::PlayerError>(path)
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                if this.load_generation != gen {
                    return;
                }
                match result {
                    Ok(_) => {
                        this.player_pending = None;
                        if let Some(player) = &this.player {
                            this.player_snap = player.snapshot();
                        }
                    }
                    Err(error) => {
                        this.player_pending = None;
                        this.status = format!("{error}").into();
                    }
                }
                cx.notify();
            });
        }));
    }
}
