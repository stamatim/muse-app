//! Headless gpui-kit UI test: fixture rows render and Title sort reorders them.

mod common;

use gpui_kit::px;
use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{LibraryApp, SortDir, TrackSort};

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
