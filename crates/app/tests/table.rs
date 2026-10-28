//! Headless gpui-kit UI test: fixture rows render and Title sort reorders them.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::{px, AppContext as _, TestAppContext};
use muse_kit::{apply_muse_theme, LibraryApp, Track};

fn fixture_tracks() -> Vec<Track> {
    vec![
        Track::from_parts(
            "/charlie.flac",
            Some("Charlie".into()),
            Some("Cee".into()),
            Some("Third".into()),
            Some(140.0),
            Some("Am".into()),
            180.0,
            "flac",
            44100,
            24,
            "flac",
        ),
        Track::from_parts(
            "/alpha.wav",
            Some("Alpha".into()),
            Some("Aye".into()),
            Some("First".into()),
            Some(120.0),
            Some("8A".into()),
            90.0,
            "wav",
            48000,
            16,
            "pcm",
        ),
        Track::from_parts(
            "/bravo.aiff",
            Some("Bravo".into()),
            Some("Bee".into()),
            Some("Second".into()),
            Some(128.0),
            Some("F#m".into()),
            240.0,
            "aiff",
            44100,
            24,
            "pcm",
        ),
    ]
}

#[gpui_kit::test]
fn table_renders_fixture_rows_and_sorts_by_title(cx: &mut TestAppContext) {
    cx.update(|cx| {
        gpui_kit::init(cx);
        apply_muse_theme(cx);
    });

    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| LibraryApp::new(fixture_tracks(), "fixture vault", window, cx))
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);

        assert_eq!(window.find("sidebar-title").label(), Some("Muse"));
        assert!(window.find("track-table").visible());
        assert!(window.find("status").visible());
        assert_eq!(window.find("vault-path").label(), Some("fixture vault"));

        assert_eq!(window.find("cell-0-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-1-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-2-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-0-key").label(), Some("8A"));
        assert_eq!(window.find("cell-1-time").label(), Some("1:30"));
        assert_eq!(
            window.find("cell-2-quality").label(),
            Some("24-bit 44.1kHz")
        );

        assert!(window.find("cell-0-title").bounds().size.width > px(0.));
        assert!(window.find("col-title").visible());
        assert!(window.find(("icon-sort", 0usize)).visible());

        // DataTable cycles Default → Descending → Ascending on the sort icon.
        window.click(("icon-sort", 0usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Charlie"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Alpha"));

        window.click(("icon-sort", 0usize), cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert_eq!(window.find("cell-1-title").label(), Some("Bravo"));
        assert_eq!(window.find("cell-2-title").label(), Some("Charlie"));

        window.click("cell-1-title", cx);
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).titles(cx), ["Alpha", "Bravo", "Charlie"]);
        assert_eq!(library.read(cx).selected_row(cx), Some(1));
    });
}

#[gpui_kit::test]
fn open_error_is_visible_in_the_window(cx: &mut TestAppContext) {
    cx.update(|cx| {
        gpui_kit::init(cx);
        apply_muse_theme(cx);
    });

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
