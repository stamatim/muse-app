use std::sync::Arc;

use gpui_kit::base::ElementExt as _;
use gpui_kit::component::slider::Slider;
use gpui_kit::component::ActiveTheme as _;
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    div, px, relative, AppContext as _, Bounds, Context, FontWeight, InteractiveElement as _,
    IntoElement, MouseButton, MouseDownEvent, MouseMoveEvent, ParentElement as _, Pixels,
    StatefulInteractiveElement as _, Styled as _, TestSupportExt as _, Window,
};

use crate::cover_el::cover_element;
use crate::library::LibraryApp;
use crate::playback::{
    cycle_speed, format_playhead, format_speed, play_button_state, remaining_label,
    PlayButtonState, PLAYER_CONTROL, PLAYER_PLAY,
};
use crate::queue::{play_from_list, repeat_label, retreat_queue, upcoming, AdvanceOpts, QueueStep};
use crate::scrubber::{
    bar_played, downsample_file_peaks, FILE_PEAK_BARS, PLAYHEAD, SEEK_HIT, SEEK_TRACK,
};
use crate::space::{RADIUS_LG, RADIUS_MD};
use crate::tracks::{track_artist_line, track_title, Track};

impl LibraryApp {
    pub(crate) fn render_player(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let path = self.now_playing_path();
        let loaded = self.player_path().is_some();
        let playing = self.player_snap.playing;
        let can_start = self.selected_path.is_some() || loaded;
        let state = play_button_state(loaded, playing, can_start);
        let track = path.as_deref().and_then(|path| self.lookup_track(path, cx));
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
        let elapsed = format_playhead(self.player_position().max(0.0));
        let remain = remaining_label(self.player_position(), duration);
        let speed = format_speed(self.speed);
        let initial = track
            .as_ref()
            .map(Track::initial)
            .unwrap_or_else(|| "·".into());
        let cover = self.cover_src(path.as_deref());
        let has_queue = loaded || !upcoming(&self.queue).is_empty();
        let shuffle = self.queue.shuffle;
        let repeat = self.queue.repeat;

        div()
            .id("player-wrap")
            .test_support()
            .relative()
            .px_4()
            .py_2()
            .border_t_1()
            .border_color(cx.theme().border)
            .bg(cx.theme().background)
            .children(self.queue_open.then(|| {
                div()
                    .absolute()
                    .left(px(16.))
                    .w(px(360.))
                    .bottom(px(92.))
                    .child(self.render_queue_panel(cx))
            }))
            .child(
                div()
                    .id("player-bar")
                    .test_support()
                    .aria_label("Playback")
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
                            .aria_label(if self.queue_open {
                                "Hide queue"
                            } else {
                                "Show queue"
                            })
                            .w(px(PLAYER_CONTROL))
                            .h(px(PLAYER_CONTROL))
                            .cursor_pointer()
                            .on_click(cx.listener(|this, _, _, cx| {
                                cx.stop_propagation();
                                this.toggle_queue_open(cx);
                            }))
                            .child(cover_element(
                                cover.as_deref(),
                                PLAYER_CONTROL,
                                10.0,
                                initial,
                                "player-art",
                                cx.theme().secondary,
                            )),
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
                    .child(self.transport_hit(
                        "shuffle",
                        if shuffle { "Shuffle on" } else { "Shuffle off" },
                        "⇄",
                        shuffle,
                        cx,
                        |this, _, cx| this.toggle_shuffle(cx),
                    ))
                    .child(self.transport_hit(
                        "prev",
                        "Previous",
                        "⏮",
                        false,
                        cx,
                        |this, window, cx| {
                            this.play_adjacent(-1, window, cx);
                        },
                    ))
                    .child(self.render_play_button(state, cx))
                    .child(self.transport_hit(
                        "next",
                        "Next",
                        "⏭",
                        false,
                        cx,
                        |this, window, cx| {
                            this.play_adjacent(1, window, cx);
                        },
                    ))
                    .child(self.transport_hit(
                        "repeat",
                        repeat_label(repeat),
                        match repeat {
                            crate::queue::RepeatMode::One => "🔂",
                            crate::queue::RepeatMode::All => "🔁",
                            crate::queue::RepeatMode::Off => "repeat",
                        },
                        repeat != crate::queue::RepeatMode::Off,
                        cx,
                        |this, _, cx| this.cycle_repeat_mode(cx),
                    ))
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
                    .child(self.render_scrubber(cx, duration, loaded, has_queue))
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
                                this.apply_speed(next, cx);
                                cx.notify();
                            }))
                            .child(speed),
                    )
                    .child(self.transport_hit(
                        "queue-toggle",
                        if self.queue_open {
                            "Hide queue"
                        } else {
                            "Show queue"
                        },
                        if self.queue_open { "▾" } else { "▴" },
                        self.queue_open,
                        cx,
                        |this, _, cx| this.toggle_queue_open(cx),
                    )),
            )
    }

    fn render_scrubber(
        &self,
        cx: &mut Context<Self>,
        duration: f64,
        loaded: bool,
        _has_queue: bool,
    ) -> impl IntoElement {
        let progress = self.player_progress();
        let peaks = self.file_peaks().map(|peaks| peaks.to_vec());
        let accent = cx.theme().blue;
        let muted = cx.theme().muted;
        let playhead = cx.theme().foreground;
        let disabled = !loaded || duration <= 0.0;
        div()
            .id("scrubber")
            .test_support()
            .aria_label("Seek")
            .flex_1()
            .h(px(SEEK_HIT))
            .min_w(px(120.))
            .flex()
            .items_center()
            .cursor_pointer()
            .on_prepaint({
                let entity = cx.entity().downgrade();
                move |bounds: Bounds<Pixels>, _, cx| {
                    entity
                        .update(cx, |this, _| {
                            this.capture_scrub_bounds(bounds);
                        })
                        .ok();
                }
            })
            .when(!disabled, |this| {
                this.on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, event: &MouseDownEvent, window, cx| {
                        let x: f32 = event.position.x.into();
                        this.begin_scrub(x, window, cx);
                    }),
                )
                .on_mouse_move(cx.listener(|this, event: &MouseMoveEvent, _, cx| {
                    if this.scrub_drag.phase != crate::scrubber::DragPhase::Idle {
                        let x: f32 = event.position.x.into();
                        this.move_scrub(x, true, cx);
                    }
                }))
                .on_mouse_up(
                    MouseButton::Left,
                    cx.listener(|this, _, _, cx| {
                        this.end_scrub(cx);
                    }),
                )
            })
            .child(
                div()
                    .id("seek-track")
                    .test_support()
                    .w_full()
                    .h(px(SEEK_TRACK))
                    .rounded(px(RADIUS_LG))
                    .bg(cx.theme().secondary)
                    .relative()
                    .overflow_hidden()
                    .flex()
                    .items_center()
                    .child(
                        if let Some(peaks) = peaks.filter(|peaks| {
                            crate::scrubber::has_usable_peaks(Some(peaks.as_slice()))
                        }) {
                            let bars = downsample_file_peaks(&peaks, FILE_PEAK_BARS);
                            div()
                                .id("seek-waveform")
                                .test_support()
                                .absolute()
                                .inset_0()
                                .flex()
                                .flex_row()
                                .items_center()
                                .children(bars.iter().enumerate().map(|(index, magnitude)| {
                                    let played = bar_played(index, FILE_PEAK_BARS, progress);
                                    div()
                                        .flex_1()
                                        .h(px((*magnitude * SEEK_TRACK).max(2.0)))
                                        .bg(if played { accent } else { muted })
                                }))
                                .into_any_element()
                        } else {
                            div()
                                .id("seek-solid")
                                .test_support()
                                .absolute()
                                .inset_0()
                                .flex()
                                .flex_row()
                                .child(
                                    div()
                                        .h_full()
                                        .w(relative(progress.clamp(0.0, 1.0) as f32))
                                        .bg(accent),
                                )
                                .into_any_element()
                        },
                    )
                    .child(
                        div()
                            .id("seek-playhead")
                            .test_support()
                            .absolute()
                            .top_0()
                            .left(relative(progress.clamp(0.0, 1.0) as f32))
                            .ml(px(-PLAYHEAD / 2.0))
                            .w(px(PLAYHEAD))
                            .h_full()
                            .bg(playhead),
                    ),
            )
    }

    fn transport_hit(
        &self,
        id: &'static str,
        label: &'static str,
        glyph: &'static str,
        active: bool,
        cx: &mut Context<Self>,
        on_click: impl Fn(&mut Self, &mut Window, &mut Context<Self>) + 'static,
    ) -> impl IntoElement {
        div()
            .id(id)
            .test_support()
            .aria_label(label)
            .w(px(PLAYER_CONTROL))
            .h(px(PLAYER_CONTROL))
            .rounded(px(RADIUS_MD))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .when(active, |this| this.bg(cx.theme().secondary))
            .on_click(cx.listener(move |this, _, window, cx| {
                cx.stop_propagation();
                on_click(this, window, cx);
            }))
            .child(if glyph == "repeat" { "🔁" } else { glyph })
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
            if !self.is_playable(&path) {
                return;
            }
            let context = self.playable_list(cx);
            self.apply_queue_step(
                QueueStep {
                    queue: play_from_list(self.queue.clone(), path.clone(), context),
                    play: Some(path),
                    ended: false,
                },
                cx,
            );
            let _ = window;
        }
    }

    pub fn play_adjacent(&mut self, delta: i32, window: &mut Window, cx: &mut Context<Self>) {
        let playable = |path: &str| self.is_playable(path);
        let step = if delta < 0 {
            retreat_queue(self.queue.clone(), playable, self.player_snap.position_secs)
        } else {
            crate::queue::advance_queue(
                self.queue.clone(),
                playable,
                Some(AdvanceOpts { manual: true }),
            )
        };
        if step.play.is_none() && self.queue.current.is_none() {
            if let Some(path) = self
                .selected_path
                .clone()
                .filter(|path| self.is_playable(path))
            {
                self.play_selected(window, cx);
                let _ = path;
            }
            return;
        }
        self.apply_queue_step(step, cx);
    }

    pub(crate) fn play_path(&mut self, path: String, cx: &mut Context<Self>) {
        let Some(player) = self.player.clone() else {
            self.status = "No player".into();
            cx.notify();
            return;
        };
        self.load_generation = self.load_generation.wrapping_add(1);
        let gen = self.load_generation;
        self.player_pending = Some(path.clone());
        self.peaks.request(path.clone());
        self.ensure_covers(cx);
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
                        if let Some(path) = this.player_path() {
                            this.peaks.request(path);
                        }
                    }
                    Err(error) => {
                        this.player_pending = None;
                        this.status = format!("{error}").into();
                        let failed = this.queue.current.clone();
                        if let Some(failed) = failed {
                            let step = crate::queue::advance_queue(
                                crate::queue::drop_queue_path(this.queue.clone(), &failed),
                                |path| path != failed && this.is_playable(path),
                                None,
                            );
                            if step.play.as_deref() != Some(failed.as_str()) {
                                this.apply_queue_step(step, cx);
                            }
                        }
                    }
                }
                cx.notify();
            });
        }));
    }
}
