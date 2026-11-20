//! gpui-kit library window for Muse (`muse-kit`).
//!
//! This crate is the Kit UI. It does not replace `apps/desktop` and must not
//! be wired into the gpuix process.

mod actions;
mod cache;
mod cover_el;
mod covers;
mod host;
mod library;
mod palette;
mod playback;
mod queue;
mod scrubber;
pub mod space;
mod table;
mod theme;
mod toasts;
mod track_actions;
mod tracks;
mod vault;

pub use actions::{
    init as init_app, OpenSettings, ToggleCommandPalette, TrackCopyPath, TrackIdentify, TrackReveal,
};
pub use cache::{
    load_records, load_tracks, open_library_from_settings, open_vault_tracks, CacheError,
};
pub use library::{room_label, AppView, LibraryApp, LibraryOpen, RoomCounts};
pub use muse_domain::{
    load_app_settings, open_resolved, sync_index, AppSettings, IndexCache, KeyNotation, Library,
    PlayQueue, Room, SortDir, SyncIndexOptions, TrackSort,
};
pub use theme::apply_muse_theme;
pub use track_actions::TrackActionId;
pub use tracks::{format_duration, format_quality, to_camelot, Track};
pub use vault::{
    cache_path, default_settings_path, parse_cli_vault, resolve_vault, settings_vault_path_raw,
    vault_from_settings, ResolvedVault, VaultSource,
};
