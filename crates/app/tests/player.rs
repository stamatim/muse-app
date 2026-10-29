//! Player-bar state on a silent output (Linux CI has no CoreAudio).

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, Track};

fn silent_player() {
    unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
}

#[gpui_kit::test]
fn play_button_stays_idle_until_a_track_is_loaded(cx: &mut gpui_kit::TestAppContext) {
    silent_player();
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("play-button").label(), Some("Play"));
        assert_eq!(
            window.find("now-playing-title").label(),
            Some("Nothing playing")
        );
        window.click("cell-0-title", cx);
        assert_eq!(window.find("play-button").label(), Some("Play"));
        assert!(!library.read(cx).player_playing());
        assert!(library.read(cx).player_path().is_none());
    })
    .unwrap();
}

#[gpui_kit::test]
fn play_pause_prev_next_and_same_speed_do_not_seek(cx: &mut gpui_kit::TestAppContext) {
    silent_player();
    let dir = tempfile::tempdir().unwrap();
    let one = dir.path().join("one.wav");
    let two = dir.path().join("two.wav");
    common::sine_wav(&one, 220.0, 1.5);
    common::sine_wav(&two, 330.0, 1.5);

    let cache = IndexCache::memory().unwrap();
    let tracks = vec![
        Track::from_parts(
            one.to_string_lossy().into_owned(),
            Some("One".into()),
            Some("Aye".into()),
            None,
            Some(120.0),
            Some("8A".into()),
            1.5,
            "wav",
            44100,
            16,
            "pcm",
        ),
        Track::from_parts(
            two.to_string_lossy().into_owned(),
            Some("Two".into()),
            Some("Bee".into()),
            None,
            Some(128.0),
            Some("9A".into()),
            1.5,
            "wav",
            44100,
            16,
            "pcm",
        ),
    ];
    for track in &tracks {
        cache.upsert(&track.record).unwrap();
    }

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "player".into(),
                    open_error: None,
                    enable_player: true,
                },
                window,
                cx,
            )
        })
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.play_selected(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("play-button").label(), Some("Pause"));
        assert_eq!(window.find("now-playing-title").label(), Some("One"));
        assert!(library.read(cx).player_playing());
        let path = library.read(cx).player_path();
        assert!(
            path.as_deref()
                .is_some_and(|value| value.ends_with("one.wav")),
            "{path:?}"
        );

        library.update(cx, |this, cx| {
            this.toggle_play(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(!library.read(cx).player_playing());
        assert_eq!(window.find("play-button").label(), Some("Play"));

        library.update(cx, |this, cx| {
            this.play_adjacent(1, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("now-playing-title").label(), Some("Two"));
        assert!(library.read(cx).player_playing());
        library.update(cx, |this, _cx| {
            this.apply_speed(1.0);
            assert_eq!(this.player_speed(), 1.0);
            this.apply_speed(1.25);
            assert_eq!(this.player_speed(), 1.25);
            this.apply_speed(1.25);
            assert_eq!(this.player_speed(), 1.25);
        });
        window.render_frame(cx);
        assert_eq!(window.find("speed").label(), Some("1.25×"));
    })
    .unwrap();
}
