//! GPUI actions, keybindings, and the native macOS application menu.
//!
//! Palette, menus, and shortcuts share these types so a command has one handler.

use gpui_kit::{actions, App, KeyBinding, Menu, MenuItem};

actions!(
    muse,
    [
        ToggleCommandPalette,
        ToggleInspector,
        ToggleQueue,
        OpenSettings,
        GoInbox,
        GoCollection,
        GoDj,
        GoCold,
        RebuildIndex,
        IdentifyInbox,
        CancelJob,
        PlayToggle,
        QueueNext,
        QueuePrev,
        QueueShuffle,
        QueueRepeat,
        QueueClear,
        TrackPlay,
        TrackPlayNext,
        TrackAddQueue,
        TrackReveal,
        TrackCopyPath,
        TrackIdentify,
        TrackProcess,
        TrackDjOn,
        TrackDjOff,
        TrackCold,
        TrackTrash,
        Quit,
    ]
);

/// Bind shortcuts, install the menu bar, and handle Quit at app scope.
///
/// Bindings are registered before `set_menus` so native items show accelerators.
pub fn init(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("secondary-k", ToggleCommandPalette, None),
        KeyBinding::new("secondary-i", ToggleInspector, None),
        KeyBinding::new("secondary-\\", ToggleInspector, None),
        KeyBinding::new("secondary-]", ToggleInspector, None),
        KeyBinding::new("secondary-right", QueueNext, None),
        KeyBinding::new("secondary-left", QueuePrev, None),
        KeyBinding::new("secondary-comma", OpenSettings, None),
        KeyBinding::new("secondary-q", Quit, None),
    ]);
    cx.set_menus(app_menus());
    cx.on_action(|_: &Quit, cx| cx.quit());
}

pub fn app_menus() -> Vec<Menu> {
    vec![
        Menu::new("Muse").items([
            MenuItem::action("Settings…", OpenSettings),
            MenuItem::separator(),
            MenuItem::action("Quit", Quit),
        ]),
        Menu::new("View").items([
            MenuItem::action("Inbox", GoInbox),
            MenuItem::action("Collection", GoCollection),
            MenuItem::action("DJ library", GoDj),
            MenuItem::action("Cold storage", GoCold),
            MenuItem::action("Settings", OpenSettings),
            MenuItem::separator(),
            MenuItem::action("Inspector", ToggleInspector),
            MenuItem::action("Command Palette", ToggleCommandPalette),
            MenuItem::action("Now playing", ToggleQueue),
        ]),
        Menu::new("Playback").items([
            MenuItem::action("Play/Pause", PlayToggle),
            MenuItem::action("Next Track", QueueNext),
            MenuItem::action("Previous Track", QueuePrev),
            MenuItem::separator(),
            MenuItem::action("Shuffle", QueueShuffle),
            MenuItem::action("Cycle Repeat", QueueRepeat),
            MenuItem::action("Clear Queue", QueueClear),
        ]),
        Menu::new("Track").items([
            MenuItem::action("Play", TrackPlay),
            MenuItem::action("Play Next", TrackPlayNext),
            MenuItem::action("Add to Queue", TrackAddQueue),
            MenuItem::separator(),
            MenuItem::action("Reveal in Finder", TrackReveal),
            MenuItem::action("Copy Path", TrackCopyPath),
            MenuItem::separator(),
            MenuItem::action("Identify", TrackIdentify),
            MenuItem::action("Mark processed", TrackProcess),
            MenuItem::action("Add to DJ library", TrackDjOn),
            MenuItem::action("Remove from DJ library", TrackDjOff),
            MenuItem::action("Move to cold storage", TrackCold),
            MenuItem::action("Move to Trash…", TrackTrash),
        ]),
        Menu::new("Library").items([
            MenuItem::action("Rebuild Index", RebuildIndex),
            MenuItem::action("Identify Inbox", IdentifyInbox),
            MenuItem::action("Cancel Job", CancelJob),
        ]),
    ]
}
