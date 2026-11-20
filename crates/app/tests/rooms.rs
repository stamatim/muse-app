//! Room tabs, heading/counts, DJ hide, search, and sidebar spacing.

mod common;

use gpui_kit::test::TestWindowExt;
use gpui_kit::{px, AppContext as _};
use muse_kit::space::sidebar as sidebar_space;
use muse_kit::{AppSettings, AppView, IndexCache, LibraryApp, LibraryOpen, Room, Track};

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

#[gpui_kit::test]
fn sidebar_items_are_inset_with_hit_targets(cx: &mut gpui_kit::TestAppContext) {
    let (handle, _) = common::open_library(cx, common::room_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);

        let nav = window.find("library-nav").bounds();
        let heading = window.find("sidebar-heading").bounds();
        let title = window.find("sidebar-title").bounds();
        let inbox = window.find("room-inbox").bounds();
        let collection = window.find("room-collection").bounds();
        let cold = window.find("room-cold").bounds();
        let inbox_count = window.find("count-inbox").bounds();
        let collection_count = window.find("count-collection").bounds();
        let pad = px(sidebar_space::PAD);
        let item_pad = px(sidebar_space::ITEM_PAD_X);
        let item_gap = px(sidebar_space::ITEM_GAP);
        let group_gap = px(sidebar_space::GROUP_GAP);
        let hit = px(sidebar_space::ITEM_HEIGHT);

        assert_eq!(nav.size.width, px(sidebar_space::WIDTH));
        assert_eq!(inbox.size.height, hit);
        assert_eq!(collection.size.height, hit);
        assert_eq!(cold.size.height, hit);

        assert_eq!(inbox.left() - nav.left(), pad);
        assert!(nav.right() - inbox.right() >= pad - px(1.));
        assert!(inbox.left() > nav.left());
        assert!(inbox.right() < nav.right());
        assert!(title.top() > nav.top());
        assert!(inbox.bottom() < nav.bottom());

        assert_eq!(heading.left(), inbox.left());
        assert_eq!(inbox.left(), collection.left());
        assert_eq!(collection.left(), cold.left());
        assert_eq!(inbox.right(), collection.right());
        assert_eq!(title.left(), inbox.left() + item_pad);

        assert_eq!(collection.top() - inbox.bottom(), item_gap);
        assert_eq!(cold.top() - collection.bottom(), item_gap);
        assert_eq!(inbox.top() - heading.bottom(), group_gap);

        assert!(inbox_count.right() <= inbox.right());
        assert_eq!(inbox_count.right(), collection_count.right());
        assert!(inbox_count.left() > title.left());

        let settings = window.find("room-settings").bounds();
        assert_eq!(settings.size.height, hit);
        assert_eq!(settings.left(), inbox.left());
        assert_eq!(settings.top() - cold.bottom(), item_gap);
    })
    .unwrap();
}

#[gpui_kit::test]
fn settings_row_opens_the_folders_and_metadata_panes(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::room_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.find("room-settings").visible());
        assert_eq!(
            window.find("sidebar-caption").label(),
            Some("Workshop before the booth · ⌘K")
        );
        window.click("room-settings", cx);
        window.render_frame(cx);
        assert_eq!(window.find("settings-heading").label(), Some("Settings"));
        assert!(window.find("settings-folders").visible());
        assert!(window.find("settings-vault").visible());
        assert!(window.find("settings-dj").visible());
        assert!(window.find("settings-save-paths").visible());
        assert_eq!(
            window.find("settings-save-paths").bounds().size.height,
            px(muse_kit::space::HIT_TARGET)
        );

        window.click("settings-tab-fields", cx);
        window.render_frame(cx);
        assert!(window.find("settings-fields").visible());
        assert!(window.try_find("settings-folders").is_none());
        assert_eq!(library.read(cx).view(), AppView::Settings);
        assert_eq!(library.read(cx).heading_label(), "Settings");

        window.click("room-inbox", cx);
        window.render_frame(cx);
        assert_eq!(library.read(cx).view(), AppView::Room(Room::Inbox));
        assert!(window.find("track-table").visible());
    })
    .unwrap();
}

#[gpui_kit::test]
fn command_palette_opens_and_closes(cx: &mut gpui_kit::TestAppContext) {
    let (handle, library) = common::open_library(cx, common::room_tracks());

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.try_find("command-palette").is_none());
        library.update(cx, |this, cx| {
            this.toggle_palette_open(window, cx);
        });
        window.render_frame(cx);
        assert!(window.find("command-palette").visible());
        assert!(library.read(cx).palette_open());
        library.update(cx, |this, cx| {
            this.toggle_palette_open(window, cx);
        });
        window.render_frame(cx);
        assert!(window.try_find("command-palette").is_none());
        assert!(!library.read(cx).palette_open());
    })
    .unwrap();
}

#[gpui_kit::test]
fn process_dj_cold_and_trash_move_files_and_toast(cx: &mut gpui_kit::TestAppContext) {
    let vault = tempfile::tempdir().unwrap();
    let dj = tempfile::tempdir().unwrap();
    let trash_home = tempfile::tempdir().unwrap();
    unsafe { std::env::set_var("XDG_DATA_HOME", trash_home.path()) };

    std::fs::create_dir_all(vault.path().join("inbox")).unwrap();
    let file = vault.path().join("inbox/dump.wav");
    common::sine_wav(&file, 196.0, 0.4);
    let mut settings = AppSettings::default();
    settings.vault_path = Some(vault.path().to_string_lossy().into());
    settings.dj_library_path = Some(dj.path().to_string_lossy().into());

    let (handle, library) = common::open_vault(cx, settings);

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        assert!(window.find("identify-inbox").visible());
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.identify_inbox_now(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.set_inspector_tag("title", "Keeper", window, cx);
            this.set_inspector_tag("artist", "Aye", window, cx);
            this.save_selected_tags(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update_window(handle.into(), |_, window, cx| {
        window.render_frame(cx);
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.run_write_action(muse_kit::TrackActionId::Process, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();

    cx.update(|cx| {
        assert_eq!(library.read(cx).room(), Room::Collection);
        assert!(library
            .read(cx)
            .last_toast_title()
            .is_some_and(|title| title.contains("processed")));
    });

    let processed = vault.path().join("collection").join("Aye - Keeper.wav");
    assert!(processed.exists(), "processed file should be in collection");
    assert!(!file.exists(), "inbox original should have moved");

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.select_index(0, window, cx);
            this.run_write_action(muse_kit::TrackActionId::DjOn, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(dj.path().join("Aye - Keeper.wav").exists());
    cx.update(|cx| {
        assert!(library
            .read(cx)
            .last_toast_title()
            .is_some_and(|title| title.to_lowercase().contains("dj")));
    });

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.switch_room(Room::Dj, window, cx);
            this.select_index(0, window, cx);
            this.run_write_action(muse_kit::TrackActionId::DjOff, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(processed.exists());

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.switch_room(Room::Collection, window, cx);
            this.select_index(0, window, cx);
            this.run_write_action(muse_kit::TrackActionId::Cold, window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(vault
        .path()
        .join("cold storage")
        .join("Aye - Keeper.wav")
        .exists());
    cx.update(|cx| {
        assert!(library
            .read(cx)
            .last_toast_title()
            .is_some_and(|title| title.contains("cold")));
    });

    cx.update_window(handle.into(), |_, window, cx| {
        library.update(cx, |this, cx| {
            this.switch_room(Room::Cold, window, cx);
            this.select_index(0, window, cx);
            this.ask_trash_selected(window, cx);
            this.confirm_trash(window, cx);
        });
    })
    .unwrap();
    cx.run_until_parked();
    assert!(!vault
        .path()
        .join("cold storage")
        .join("Aye - Keeper.wav")
        .exists());

    cx.update_window(handle.into(), |_, window, cx| {
        assert!(library
            .read(cx)
            .last_toast_title()
            .is_some_and(|title| title.to_lowercase().contains("trash")));
        library.update(cx, |this, cx| this.undo_last(window, cx));
    })
    .unwrap();
    cx.run_until_parked();
    assert!(
        vault
            .path()
            .join("cold storage")
            .join("Aye - Keeper.wav")
            .exists(),
        "undo should restore the file from Trash"
    );
}
