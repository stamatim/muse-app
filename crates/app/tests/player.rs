//! Player-bar state on a silent output (Linux CI has no CoreAudio).

mod common;

use gpui_kit::px;
use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{load_app_settings, AppSettings, IndexCache, LibraryApp, LibraryOpen, Track};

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
                    queue_path: None,
                    settings_path: None,
                    opened_vault: None,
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
        library.update(cx, |this, cx| {
            this.apply_speed(1.0, cx);
            assert_eq!(this.player_speed(), 1.0);
            this.apply_speed(1.25, cx);
            assert_eq!(this.player_speed(), 1.25);
            this.apply_speed(1.25, cx);
            assert_eq!(this.player_speed(), 1.25);
        });
        window.render_frame(cx);
        assert_eq!(window.find("speed").label(), Some("1.25×"));
    })
    .unwrap();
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
                    queue_path: None,
                    settings_path: None,
                    opened_vault: None,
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

#[gpui_kit::test]
fn click_on_the_scrubber_seeks_from_painted_bounds(cx: &mut gpui_kit::TestAppContext) {
    silent_player();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tone.wav");
    common::sine_wav(&path, 220.0, 2.0);

    let cache = IndexCache::memory().unwrap();
    let track = Track::from_parts(
        path.to_string_lossy().into_owned(),
        Some("Tone".into()),
        Some("Aye".into()),
        None,
        Some(120.0),
        Some("8A".into()),
        2.0,
        "wav",
        44100,
        16,
        "pcm",
    );
    cache.upsert(&track.record).unwrap();

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "scrub".into(),
                    open_error: None,
                    enable_player: true,
                    queue_path: None,
                    settings_path: None,
                    opened_vault: None,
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
        let scrubber = window.find("scrubber");
        assert!(scrubber.visible());
        assert!(
            scrubber.bounds().size.height >= px(40.),
            "seek hit target must stay at 40px, got {:?}",
            scrubber.bounds().size.height
        );
        let width = f32::from(scrubber.bounds().size.width);
        window.click_at("scrubber", gpui_kit::point(px(width * 0.25), px(20.)), cx);
        window.render_frame(cx);
        let progress = library.read(cx).player_progress();
        assert!(
            (progress - 0.25).abs() < 0.08,
            "click at 25% of the painted track should seek near 0.25, got {progress}"
        );
        window.click_at("scrubber", gpui_kit::point(px(width * 0.8), px(20.)), cx);
        window.render_frame(cx);
        let progress = library.read(cx).player_progress();
        assert!(
            (progress - 0.8).abs() < 0.08,
            "click at 80% of the painted track should seek near 0.8, got {progress}"
        );
        let mapped = library
            .read(cx)
            .scrub_ratio_at(f32::from(scrubber.bounds().origin.x) + width * 0.5);
        assert!(
            mapped.is_some_and(|ratio| (ratio - 0.5).abs() < 0.02),
            "ratio_from_pointer should use painted bounds, got {mapped:?}"
        );
    })
    .unwrap();
}

#[gpui_kit::test]
fn queue_json_round_trips_and_drops_tracks_missing_from_the_library(
    cx: &mut gpui_kit::TestAppContext,
) {
    let dir = tempfile::tempdir().unwrap();
    let queue_path = dir.path().join("queue.json");
    std::fs::write(
        &queue_path,
        r#"{
          "current": "/alpha.wav",
          "ahead": [],
          "next": ["/bravo.aiff", "/missing.wav"],
          "queued": [],
          "context": ["/alpha.wav", "/bravo.aiff", "/charlie.flac"],
          "history": [],
          "shuffle": false,
          "repeat": "off",
          "seed": 4
        }"#,
    )
    .unwrap();

    let cache = IndexCache::memory().unwrap();
    for track in common::fixture_tracks() {
        cache.upsert(&track.record).unwrap();
    }
    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "persist".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: Some(queue_path.clone()),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(
            library.read(cx).now_playing_path().as_deref(),
            Some("/alpha.wav")
        );
        assert_eq!(library.read(cx).upcoming(), vec!["/bravo.aiff"]);
        library.update(cx, |this, cx| {
            this.add_to_queue(vec!["/charlie.flac".into()], cx);
            this.flush_queue_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    cx.update(|cx| {
        assert_eq!(
            library.read(cx).upcoming(),
            vec!["/bravo.aiff", "/charlie.flac"]
        );
    });

    let cache = IndexCache::memory().unwrap();
    for track in common::fixture_tracks() {
        cache.upsert(&track.record).unwrap();
    }
    let (handle, reloaded) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "persist".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: Some(queue_path),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(
            reloaded.read(cx).now_playing_path().as_deref(),
            Some("/alpha.wav")
        );
        assert_eq!(
            reloaded.read(cx).upcoming(),
            vec!["/bravo.aiff", "/charlie.flac"]
        );
    })
    .unwrap();
}

#[gpui_kit::test]
fn missing_or_corrupt_queue_json_starts_empty(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("missing.json");
    let corrupt = dir.path().join("corrupt.json");
    std::fs::write(&corrupt, "{nope").unwrap();

    let cache = IndexCache::memory().unwrap();
    for track in common::fixture_tracks() {
        cache.upsert(&track.record).unwrap();
    }
    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "missing-queue".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: Some(missing.clone()),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(library.read(cx).upcoming().is_empty());
        library.update(cx, |this, cx| {
            this.add_to_queue(vec!["/alpha.wav".into()], cx);
            this.flush_queue_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(
        missing.exists(),
        "saving the queue should create queue.json when it was missing"
    );

    let cache = IndexCache::memory().unwrap();
    for track in common::fixture_tracks() {
        cache.upsert(&track.record).unwrap();
    }
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings: AppSettings::default(),
                    vault_label: "corrupt-queue".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: Some(corrupt),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(library.read(cx).upcoming().is_empty());
        assert!(library.read(cx).now_playing_path().is_none());
    })
    .unwrap();
}

const QUEUE_JSON_BYTES: &str =
    "{\n  \"current\": \"/keep.wav\",\n  \"next\": [\"/also.wav\"],\n  \"gpuixOnly\": 1\n}\n";

#[gpui_kit::test]
fn empty_or_failed_library_leaves_queue_json_untouched(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let empty_path = dir.path().join("empty-lib.json");
    let failed_path = dir.path().join("failed-lib.json");
    std::fs::write(&empty_path, QUEUE_JSON_BYTES).unwrap();
    std::fs::write(&failed_path, QUEUE_JSON_BYTES).unwrap();
    let empty_original = std::fs::read(&empty_path).unwrap();
    let failed_original = std::fs::read(&failed_path).unwrap();

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: IndexCache::memory().unwrap(),
                    settings: AppSettings::default(),
                    vault_label: "empty-lib".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: Some(empty_path.clone()),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(
            library.read(cx).now_playing_path().as_deref(),
            Some("/keep.wav")
        );
        assert_eq!(library.read(cx).upcoming(), vec!["/also.wav"]);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        std::fs::read(&empty_path).unwrap(),
        empty_original,
        "empty library must not rewrite queue.json"
    );

    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: IndexCache::memory().unwrap(),
                    settings: AppSettings::default(),
                    vault_label: "failed-lib".into(),
                    open_error: Some("open cache failed".into()),
                    enable_player: false,
                    queue_path: Some(failed_path.clone()),
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(library.read(cx).upcoming().is_empty());
        assert!(library.read(cx).now_playing_path().is_none());
        library.update(cx, |this, cx| {
            this.add_to_queue(vec!["/alpha.wav".into()], cx);
            this.flush_queue_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        std::fs::read(&failed_path).unwrap(),
        failed_original,
        "failed library open must not rewrite queue.json"
    );
}

const SETTINGS_JSON: &str = r#"{
  "vaultPath": "/music/muse",
  "djLibraryPath": "/music/dj",
  "keyNotation": "camelot",
  "volume": 0.5,
  "gpuixOnly": 1,
  "nested": { "keep": true }
}
"#;

#[gpui_kit::test]
fn settings_json_round_trips_unknown_keys_and_skips_startup_write(
    cx: &mut gpui_kit::TestAppContext,
) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    std::fs::write(&settings_path, SETTINGS_JSON).unwrap();
    let original = std::fs::read(&settings_path).unwrap();
    let settings = load_app_settings(&settings_path).unwrap();
    assert_eq!(
        settings
            .extra
            .get("gpuixOnly")
            .and_then(|value| value.as_i64()),
        Some(1)
    );

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: IndexCache::memory().unwrap(),
                    settings,
                    vault_label: "settings".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: None,
                    settings_path: Some(settings_path.clone()),
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        std::fs::read(&settings_path).unwrap(),
        original,
        "opening muse-kit must not write settings.json"
    );

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.toggle_mute(window, cx);
            this.flush_settings_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    let raw = std::fs::read_to_string(&settings_path).unwrap();
    assert!(
        raw.contains("\"gpuixOnly\": 1"),
        "unknown keys must round-trip: {raw}"
    );
    assert!(
        raw.contains("\"keep\": true"),
        "nested unknown keys must round-trip: {raw}"
    );
    assert!(raw.contains("\"vaultPath\": \"/music/muse\""), "{raw}");
    assert!(raw.contains("\"muted\": true"), "{raw}");
    assert!(!std::path::PathBuf::from(format!("{}.tmp", settings_path.display())).exists());
}

#[gpui_kit::test]
fn missing_settings_json_is_created_only_after_a_user_change(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: IndexCache::memory().unwrap(),
                    settings: AppSettings::default(),
                    vault_label: "missing-settings".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: None,
                    settings_path: Some(settings_path.clone()),
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
    assert!(
        !settings_path.exists(),
        "a missing settings.json must stay missing until the user changes a setting"
    );

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.toggle_mute(window, cx);
            this.flush_settings_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(
        settings_path.exists(),
        "the first user change should create settings.json"
    );
}

#[gpui_kit::test]
fn corrupt_settings_json_is_never_clobbered(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    std::fs::write(&settings_path, "{nope").unwrap();
    let original = std::fs::read(&settings_path).unwrap();

    common::boot(cx);
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: IndexCache::memory().unwrap(),
                    settings: AppSettings::default(),
                    vault_label: "corrupt-settings".into(),
                    open_error: None,
                    enable_player: false,
                    queue_path: None,
                    settings_path: None,
                    opened_vault: None,
                },
                window,
                cx,
            )
        })
    });
    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.toggle_mute(window, cx);
            this.flush_settings_persist(cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        std::fs::read(&settings_path).unwrap(),
        original,
        "a failed settings load must not clobber the corrupt file"
    );
}

fn open_with_settings(
    cx: &mut gpui_kit::TestAppContext,
    settings: AppSettings,
    settings_path: std::path::PathBuf,
    opened_vault: Option<std::path::PathBuf>,
) -> (
    gpui_kit::WindowHandle<gpui_kit::base::Root>,
    gpui_kit::Entity<LibraryApp>,
) {
    common::boot(cx);
    common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    settings_path: Some(settings_path),
                    opened_vault,
                    ..LibraryOpen::new(IndexCache::memory().unwrap(), settings, "settings")
                },
                window,
                cx,
            )
        })
    })
}

#[gpui_kit::test]
fn exit_writes_a_change_still_waiting_on_the_debounce(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    let (handle, library) =
        open_with_settings(cx, AppSettings::default(), settings_path.clone(), None);

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            // Debounced: nothing is written until the timer fires.
            this.toggle_mute(window, cx);
        });
    })
    .unwrap();
    assert!(!settings_path.exists());

    cx.update(|cx| library.update(cx, |this, _| this.write_pending_now()));
    let raw = std::fs::read_to_string(&settings_path).unwrap();
    assert!(raw.contains("\"muted\": true"), "{raw}");
}

#[gpui_kit::test]
fn save_paths_keeps_the_vault_this_session_opened(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    let settings = AppSettings {
        vault_path: Some("/disk/vault".into()),
        ..AppSettings::default()
    };
    let (handle, library) = open_with_settings(
        cx,
        settings,
        settings_path.clone(),
        Some("/cli/vault".into()),
    );

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(library.read(cx).settings_vault_draft(cx), "/cli/vault");
        window.click("room-settings", cx);
        window.render_frame(cx);
        window.click("settings-save-paths", cx);
        window.render_frame(cx);
        // Same vault as the session: save only, no reopen.
        assert_eq!(window.find("status").label(), Some("Saved paths"));
        assert_eq!(
            library.read(cx).settings().vault_path.as_deref(),
            Some("/cli/vault")
        );
    })
    .unwrap();
}
