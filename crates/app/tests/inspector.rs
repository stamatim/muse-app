//! Inspector fill, BPM/key persist across reload, key notation.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, KeyNotation, LibraryApp, LibraryOpen};

#[gpui_kit::test]
fn selecting_a_row_fills_the_inspector(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(
            window.find("inspector-empty").label(),
            Some("No track selected")
        );

        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("inspector-title").label(), Some("Alpha"));
        assert_eq!(window.find("inspector-artist").label(), Some("Aye"));
        assert_eq!(window.find("inspector-bpm").value(), Some("120"));
        assert_eq!(window.find("inspector-key").value(), Some("8A"));
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).inspector_bpm_value(cx), "120");
        assert_eq!(library.read(cx).inspector_key_value(cx), "8A");
        assert!(library.read(cx).inspector_open());
    });
}

#[gpui_kit::test]
fn bpm_and_key_edit_persists_across_reload(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("cache.sqlite");
    let cache = IndexCache::open(&db).unwrap();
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
            this.set_inspector_fields("132", "9A", window, cx);
            this.commit_library_fields(window, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("inspector-bpm").value(), Some("132"));
        assert_eq!(window.find("inspector-key").value(), Some("9A"));
        assert_eq!(window.find("cell-0-bpm").label(), Some("132"));
        assert_eq!(window.find("cell-0-key").label(), Some("9A"));
    })
    .unwrap();

    let reloaded = IndexCache::open(&db).unwrap();
    let record = reloaded.by_path("/alpha.wav").unwrap().unwrap();
    assert_eq!(record.bpm, Some(132.0));
    assert_eq!(record.musical_key.as_deref(), Some("9A"));
    assert!(record.bpm_user_edited);
    assert!(record.key_user_edited);

    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache: reloaded,
                    settings: AppSettings::default(),
                    vault_label: "persist".into(),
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
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("inspector-bpm").value(), Some("132"));
        assert_eq!(window.find("inspector-key").value(), Some("9A"));
        assert_eq!(window.find("cell-0-bpm").label(), Some("132"));
    })
    .unwrap();
}

#[gpui_kit::test]
fn key_column_follows_musical_notation_setting(cx: &mut gpui_kit::TestAppContext) {
    common::boot(cx);
    let cache = IndexCache::memory().unwrap();
    for track in common::fixture_tracks() {
        cache.upsert(&track.record).unwrap();
    }
    let mut settings = AppSettings::default();
    settings.key_notation = Some(KeyNotation::Musical);

    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings,
                    vault_label: "notation".into(),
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
        assert_eq!(window.find("cell-0-key").label(), Some("Am"));
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("inspector-key").value(), Some("Am"));
    })
    .unwrap();
}

#[gpui_kit::test]
fn key_notation_toggle_persists_to_settings_json(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let settings_path = dir.path().join("settings.json");
    common::boot(cx);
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
                    vault_label: "notation-persist".into(),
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
        assert_eq!(window.find("cell-0-key").label(), Some("8A"));
        library.update(cx, |this, cx| {
            this.set_key_notation(KeyNotation::Musical, window, cx);
            this.flush_settings_persist(cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("cell-0-key").label(), Some("Am"));
        assert_eq!(library.read(cx).key_notation(), KeyNotation::Musical);
    })
    .unwrap();
    cx.run_until_parked();

    let raw = std::fs::read_to_string(&settings_path).unwrap();
    assert!(
        raw.contains("\"keyNotation\": \"musical\""),
        "key notation should persist: {raw}"
    );
}
