//! Room tabs, heading/counts, DJ hide, and search.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::AppContext as _;
use muse_kit::{AppSettings, IndexCache, LibraryApp, LibraryOpen, Room, Track};

fn upsert_all(cache: &IndexCache, tracks: &[Track]) {
    for track in tracks {
        cache.upsert(&track.record).unwrap();
    }
}

#[gpui_kit::test]
fn switching_rooms_changes_rows_and_heading(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::room_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);

        assert_eq!(window.find("library-heading").label(), Some("Inbox · 1"));
        assert_eq!(window.find("cell-0-title").label(), Some("Inbox Song"));
        assert!(window.find("room-inbox").visible());
        assert!(window.find("room-collection").visible());
        assert!(window.find("room-cold").visible());
        assert!(window.try_find("room-dj").is_none());
        assert_eq!(window.find("count-inbox").label(), Some("1"));
        assert_eq!(window.find("count-collection").label(), Some("2"));
        assert_eq!(window.find("count-cold").label(), Some("1"));

        window.click("room-collection", cx);
        assert_eq!(
            window.find("library-heading").label(),
            Some("Collection · 2")
        );
        assert_eq!(window.find("cell-0-title").label(), Some("Booth Song"));
        assert_eq!(window.find("cell-1-title").label(), Some("Kept Song"));

        window.click("room-cold", cx);
        assert_eq!(
            window.find("library-heading").label(),
            Some("Cold storage · 1")
        );
        assert_eq!(window.find("cell-0-title").label(), Some("Cold Song"));
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).room(), Room::Cold);
        assert_eq!(library.read(cx).titles(cx), ["Cold Song"]);
        assert!(!library.read(cx).dj_available());
    });
}

#[gpui_kit::test]
fn search_filters_the_current_room(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::fixture_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.set_search("Alpha", window, cx);
        });
        window.render_frame(cx);
        assert_eq!(window.find("cell-0-title").label(), Some("Alpha"));
        assert!(window.try_find("cell-1-title").is_none());
        assert_eq!(window.find("library-heading").label(), Some("Inbox · 3"));
    })
    .unwrap();

    cx.update(|cx| {
        assert_eq!(library.read(cx).titles(cx), ["Alpha"]);
        assert_eq!(library.read(cx).search_query(), "Alpha");
    });
}

#[gpui_kit::test]
fn dj_library_shows_when_path_is_set(cx: &mut gpui_kit::TestAppContext) {
    common::boot(cx);
    let cache = IndexCache::memory().unwrap();
    upsert_all(&cache, &common::room_tracks());
    let mut settings = AppSettings::default();
    settings.dj_library_path = Some("/Volumes/DJ".into());

    let (handle, library) = common::open_window(cx, |window, cx| {
        cx.new(|cx| {
            LibraryApp::from_open(
                LibraryOpen {
                    cache,
                    settings,
                    vault_label: "vault".into(),
                    open_error: None,
                    enable_player: false,
                },
                window,
                cx,
            )
        })
    });

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.find("room-dj").visible());
        assert_eq!(window.find("count-dj").label(), Some("1"));
        window.click("room-dj", cx);
        assert_eq!(
            window.find("library-heading").label(),
            Some("DJ library · 1")
        );
        assert_eq!(window.find("cell-0-title").label(), Some("Booth Song"));
    })
    .unwrap();

    cx.update(|cx| {
        assert!(library.read(cx).dj_available());
        assert_eq!(library.read(cx).room(), Room::Dj);
    });
}
