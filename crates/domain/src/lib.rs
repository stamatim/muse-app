//! Muse vault domain: cache, settings, rooms, and library sync.
//!
//! On-disk formats match `packages/domain` so the gpuix app and muse-kit can
//! open the same vault. BPM and key edits stay in SQLite and are never written
//! to audio files.

mod audio;
mod bpm;
mod cache;
mod error;
mod filename;
mod fs;
mod library;
mod library_fields;
mod muse_system;
mod musical_key;
mod rooms;
mod settings;
mod types;

pub use audio::{extension_of, format_from_path, is_audio_file};
pub use bpm::{format_bpm, parse_bpm_number, parse_bpm_opt, parse_bpm_str};
pub use cache::{migrate_cache, read_schema_version, IndexCache, LIST_COLUMNS, SCHEMA_VERSION};
pub use error::{assert_supported_platform, DomainError};
pub use filename::{
    format_filename, in_same_directory, next_available_name, sanitize_filename, DEFAULT_PATTERN,
};
pub use fs::{exists, mkdirp, stat, walk_audio, FileInfo};
pub use library::{
    open_resolved, open_vault, rebuild_index, refresh_inbox, save_library_fields, sync_index,
    IndexSyncResult, Library, NativeProbe, ProbeEngine, SyncIndexOptions,
};
pub use library_fields::{
    apply_library_field_edits, library_draft_from_track, merge_library_fields,
    preserve_user_library_edits, LibraryFieldDraft, LibraryFields,
};
pub use muse_system::{
    add_schema_field, ensure_muse_system, list_works, read_schema, read_work, remove_schema_field,
    write_schema, write_work,
};
pub use musical_key::{
    camelot_of, format_key, musical_of, parse_key, resolve_key_notation, CamelotKey, KeyNotation,
    ParsedKey, DEFAULT_KEY_NOTATION,
};
pub use rooms::{
    destination_directory, is_inside, parent_dir, resolve_path, resolve_settings, room_for_path,
};
pub use settings::{
    default_queue_path, default_settings_path, empty_settings, flush_app_settings,
    load_app_settings, load_play_queue, read_app_settings, save_app_settings, save_play_queue,
    write_json_atomic, SettingsLoad,
};
pub use types::*;
