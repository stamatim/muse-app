//! Play-queue: Play Next, Add to Queue, reorder, remove, clear, next/prev.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, Track};

fn silent_player() {
    unsafe { std::env::set_var("MUSE_PLAYER_SILENT", "1") };
}

#[gpui_kit::test]
fn add_reorder_remove_and_clear_the_queue_panel(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        window.click("inspector-add-queue", cx);
        library.update(cx, |this, cx| {
            this.select_index(1, window, cx);
            this.add_to_queue(vec![this.tracks(cx)[1].path().to_string()], cx);
            this.select_index(2, window, cx);
            this.play_next_paths(vec![this.tracks(cx)[2].path().to_string()], window, cx);
        });
        window.render_frame(cx);
        // Play Next with nothing current starts Charlie; Add to Queue stays after it.
        assert_eq!(
            library.read(cx).upcoming(),
            vec!["/alpha.wav", "/bravo.aiff"]
        );
        assert_eq!(
            library.read(cx).now_playing_path().as_deref(),
            Some("/charlie.flac")
        );

        window.click("queue-toggle", cx);
        assert!(window.find("queue-panel").visible());
        assert!(window.find("queue-item-0").visible());
        assert_eq!(window.find("queue-now-title").label(), Some("Charlie"));

        window.click("queue-down-0", cx);
        assert_eq!(
            library.read(cx).upcoming(),
            vec!["/bravo.aiff", "/alpha.wav"]
        );
        window.click("queue-up-1", cx);
        assert_eq!(
            library.read(cx).upcoming(),
            vec!["/alpha.wav", "/bravo.aiff"]
        );
        window.click("queue-remove-1", cx);
        assert_eq!(library.read(cx).upcoming(), vec!["/alpha.wav"]);
        window.click("queue-clear", cx);
        assert!(library.read(cx).upcoming().is_empty());
        assert!(window.find("queue-empty").visible());
    })
    .unwrap();
}

#[gpui_kit::test]
fn next_prev_and_end_of_track_walk_the_queue(cx: &mut gpui_kit::TestAppContext) {
    silent_player();
    let dir = tempfile::tempdir().unwrap();
    let one = dir.path().join("one.wav");
    let two = dir.path().join("two.wav");
    let three = dir.path().join("three.wav");
    common::sine_wav(&one, 220.0, 0.4);
    common::sine_wav(&two, 330.0, 0.4);
    common::sine_wav(&three, 440.0, 0.4);

    let cache = IndexCache::memory().unwrap();
    let tracks = vec![
        Track::from_parts(
            one.to_string_lossy().into_owned(),
            Some("One".into()),
            Some("Aye".into()),
            None,
            Some(120.0),
            Some("8A".into()),
            0.4,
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
            0.4,
            "wav",
            44100,
            16,
            "pcm",
        ),
        Track::from_parts(
            three.to_string_lossy().into_owned(),
            Some("Three".into()),
            Some("Cee".into()),
            None,
            Some(140.0),
            Some("10A".into()),
            0.4,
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
                    vault_label: "queue".into(),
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
        assert_eq!(window.find("now-playing-title").label(), Some("One"));
        assert_eq!(library.read(cx).upcoming().len(), 2);
        library.update(cx, |this, cx| {
            this.handle_track_ended(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("now-playing-title").label(), Some("Two"));
        library.update(cx, |this, cx| {
            this.play_adjacent(-1, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("now-playing-title").label(), Some("One"));
        library.update(cx, |this, cx| {
            this.play_adjacent(1, window, cx);
            this.play_adjacent(1, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("now-playing-title").label(), Some("Three"));
        assert!(library.read(cx).upcoming().is_empty());
    })
    .unwrap();
}
