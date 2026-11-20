//! Headless gpui-kit UI test: fixture rows render and Title sort reorders them.

mod common;

use gpui_kit::px;
use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, SortDir, Track, TrackSort};

const PNG_1X1: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x50,
    0x0f, 0x00, 0x04, 0x85, 0x01, 0x80, 0xa1, 0x28, 0x63, 0x21, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
    0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

#[gpui_kit::test]
fn table_renders_fixture_rows_and_sorts_by_title(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);

        assert_eq!(window.find("sidebar-title").label(), Some("Muse"));
        assert!(window.find("track-table").visible());
        assert!(window.find("status").visible());
        assert_eq!(window.find("vault-path").label(), Some("fixture vault"));
        assert_eq!(window.find("library-heading").label(), Some("Inbox · 3"));

        // Default domain sort is artist ASC.
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-0-key").label(), Some("8A"));
        assert_eq!(window.find("cell-0-time").label(), Some("1:30"));
        assert_eq!(window.find("cell-1-bpm").label(), Some("128"));
        assert_eq!(
            library.read(cx).tracks(cx)[1].quality_label(),
            "24-bit 44.1kHz"
        );
        assert!(window.find("cell-0-cover").visible());
        assert!(window.find("cell-0-title").bounds().size.width > px(0.));
        assert!(window.find("col-title").visible());
        assert!(window.find(("icon-sort", 1usize)).visible());

        // Cover is column 0 and not sortable; Title is column 1.
        // DataTable cycles Default → Descending → Ascending on the sort icon.
        window.click(("icon-sort", 1usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Alpha"));

        window.click(("icon-sort", 1usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Charlie"));

        window.click("cell-1-title", cx);
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).titles(cx), ["Alpha", "Bravo", "Charlie"]);
        assert_eq!(library.read(cx).selected_row(cx), Some(1));
        assert_eq!(library.read(cx).sort_by(cx), TrackSort::Title);
    });
}

#[gpui_kit::test]
fn sorting_by_bpm_and_key_uses_domain_keys(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);

        window.click(("icon-sort", 4usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-0-bpm").label(), Some("140"));

        window.click(("icon-sort", 4usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-0-bpm").label(), Some("120"));

        library.update(cx, |this, cx| {
            this.apply_sort(TrackSort::Key, SortDir::Desc, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-0-key").label(), Some("11A"));
        library.update(cx, |this, cx| {
            this.apply_sort(TrackSort::Key, SortDir::Asc, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-1-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-2-title").label(), Some("Bravo"));
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).sort_by(cx), TrackSort::Key);
        assert_eq!(library.read(cx).titles(cx), ["Alpha", "Charlie", "Bravo"]);
    });
}

#[gpui_kit::test]
fn open_error_is_visible_in_the_window(cx: &mut gpui_kit::TestAppContext) {
    common::boot(cx);
    let message = "open cache failed for /vault/.muse/cache.sqlite: unable to open database file";
    let (handle, _) = common::open_window(cx, |window, cx| {
        cx.new(|cx| LibraryApp::with_open_error(Vec::new(), "/vault  ·  cli", message, window, cx))
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(window.find("open-error").label(), Some(message));
        assert_eq!(window.find("status").label(), Some(message));
        assert_eq!(window.find("vault-path").label(), Some("/vault  ·  cli"));
    })
    .unwrap();
}

#[gpui_kit::test]
fn missing_art_keeps_the_placeholder(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.find("cell-0-cover").visible());
        assert!(window.find("cell-0-cover-placeholder").visible());
        assert!(window.try_find("cell-0-cover-image").is_none());

        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
        window.render_frame(cx);
        assert!(window.find("inspector-cover-placeholder").visible());
        assert!(window.try_find("inspector-cover-image").is_none());
        assert!(
            library.read(cx).cover_peek("/alpha.wav").is_none()
                || library.read(cx).cover_src(Some("/alpha.wav")).is_none()
        );
    })
    .unwrap();
}

#[gpui_kit::test]
fn sidecar_cover_replaces_the_placeholder(cx: &mut gpui_kit::TestAppContext) {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("night.wav");
    common::sine_wav(&audio, 220.0, 0.2);
    std::fs::write(dir.path().join("night.jpg"), PNG_1X1).unwrap();

    let cache = IndexCache::memory().unwrap();
    let path = audio.to_string_lossy().into_owned();
    let track = Track::from_parts(
        path.clone(),
        Some("Night".into()),
        Some("Bus".into()),
        None,
        Some(120.0),
        Some("8A".into()),
        0.2,
        "wav",
        44100,
        16,
        "pcm",
    );
    cache.upsert(&track.record).unwrap();

    common::boot(cx);
    let mut settings = AppSettings::default();
    settings.vault_path = Some(dir.path().to_string_lossy().into_owned());
    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings,
                    vault_label: "covers".into(),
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
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(
            library.read(cx).cover_src(Some(&path)).is_some(),
            "sidecar cover should resolve off the UI thread"
        );
        assert!(window.find("cell-0-cover-image").visible());
        assert!(window.try_find("cell-0-cover-placeholder").is_none());
        assert!(window.find("inspector-cover-image").visible());
    })
    .unwrap();
}

#[gpui_kit::test]
fn copy_path_toasts_like_gpuix(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.copy_selected_path(window, cx);
        });
        window.render_frame(cx);
        assert_eq!(library.read(cx).last_toast_title(), Some("Path copied"));
        assert_eq!(window.find("status").label(), Some("Path copied"));
    })
    .unwrap();
}

#[gpui_kit::test]
fn right_click_selects_the_row_without_panicking(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        window.right_click("cell-2-title", cx);
        window.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();

    cx.update(|cx| {
        assert_eq!(library.read(cx).selected_row(cx), Some(2));
    });
}

#[gpui_kit::test]
fn track_menu_actions_need_a_selected_track(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());
    let dispatch = |cx: &mut gpui_kit::TestAppContext| {
        cx.update_window(handle.into(), |_, window, cx| {
            window.dispatch_action(Box::new(muse_kit::TrackIdentify), cx);
        })
        .unwrap();
        cx.run_until_parked();
    };

    cx.update_window(handle.into(), |_, window, cx| window.render_frame(cx))
        .unwrap();
    // Menu bar items dispatch without the palette's enablement check.
    dispatch(cx);
    cx.update(|cx| assert_eq!(library.read(cx).last_toast_title(), None));

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| this.select_index(0, window, cx));
    })
    .unwrap();
    dispatch(cx);
    cx.update(|cx| {
        assert!(library
            .read(cx)
            .last_toast_title()
            .is_some_and(|title| title.contains("vault") || title.contains("Identifying")));
    });
}
