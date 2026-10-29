//! Read-only gpui-kit spike of Muse's library window.
//!
//! This crate is a migration experiment. It does not replace `apps/desktop`
//! and must not be wired into the gpuix process.

mod cache;
mod library;
mod theme;
mod tracks;
mod vault;

pub use cache::{load_records, load_tracks, open_vault_tracks, CacheError};
pub use library::{LibraryApp, Room};
pub use theme::apply_muse_theme;
pub use tracks::{format_duration, format_quality, to_camelot, Track};
pub use vault::{
    cache_path, default_settings_path, parse_cli_vault, resolve_vault, settings_vault_path_raw,
    vault_from_settings, ResolvedVault, VaultSource,
};
