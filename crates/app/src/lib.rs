//! gpui-kit library window for Muse (`muse-kit`).
//!
//! This crate is the Kit UI. It does not replace `apps/desktop` and must not
//! be wired into the gpuix process.

mod cache;
mod cover_el;
mod covers;
mod library;
mod playback;
mod queue;
mod scrubber;
pub mod space;
mod table;
mod theme;
mod tracks;
mod vault;

pub use cache::{
    load_records, load_tracks, open_library_from_settings, open_vault_tracks, CacheError,
};
pub use library::{room_label, LibraryApp, LibraryOpen, Room, RoomCounts};
pub use muse_domain::{AppSettings, IndexCache, KeyNotation, PlayQueue, SortDir, TrackSort};
pub use theme::apply_muse_theme;
pub use tracks::{format_duration, format_quality, to_camelot, Track};
pub use vault::{
    cache_path, default_settings_path, parse_cli_vault, resolve_vault, settings_vault_path_raw,
    vault_from_settings, ResolvedVault, VaultSource,
};
