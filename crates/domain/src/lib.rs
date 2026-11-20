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
mod identity_policy;
mod ingest;
mod job;
mod keeper;
mod library;
mod library_actions;
mod library_fields;
mod muse_system;
mod musical_key;
mod near_miss;
mod relocate;
mod rooms;
mod settings;
mod trash;
mod types;

pub use audio::{extension_of, format_from_path, is_audio_file};
pub use bpm::{format_bpm, parse_bpm_number, parse_bpm_opt, parse_bpm_str};
pub use cache::{migrate_cache, read_schema_version, IndexCache, LIST_COLUMNS, SCHEMA_VERSION};
pub use error::{assert_supported_platform, DomainError};
pub use filename::{
    format_filename, in_same_directory, next_available_name, sanitize_filename, unique_destination,
    DEFAULT_PATTERN,
};
pub use fs::{exists, mkdirp, stat, walk_audio, FileInfo};
pub use identity_policy::{
    classify_comparison, compare_probes, decide_identity, IdentityDecision, MatchClass,
    WorkComparison, NEAR_MISS_THRESHOLD, SAME_WORK_THRESHOLD,
};
pub use ingest::{
    attach_downloaded_cover, build_yt_dlp_args, find_ffmpeg, find_yt_dlp, format_ingest_status,
    plan_cover_attach, CoverAttachResult, DownloadResult, COVER_NOTE_EMBEDDED,
};
pub use job::{check_abort, format_cancelled, JobToken};
pub use keeper::{explain_keeper, keeper_score};
pub use library::{
    open_resolved, open_vault, rebuild_index, refresh_inbox, same_work, save_library_fields,
    sync_index, IndexSyncResult, Library, NativeProbe, ProbeEngine, SyncIndexOptions,
};
pub use library_actions::{
    delete_unplayable, format_identify_status, format_identify_summary, identify_inbox,
    identify_path, ingest_url, mark_processed, move_to_cold, relocate_to_room, resolve_near_miss,
    restore_from_trash, save_metadata, set_dj_library, IdentifyPathOptions, IdentifyResult,
    RestoreTrashResult, TrashUnplayableResult,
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
pub use near_miss::{
    decide_near_miss, pending_near_misses, read_near_misses, should_report_near_miss,
    upsert_near_miss, write_near_misses, NearMissDecision, NearMissRecord,
};
pub use relocate::{relocate_file, relocate_file_with, RelocateIo, StdRelocateIo};
pub use rooms::{
    destination_directory, is_inside, parent_dir, resolve_path, resolve_settings, room_for_path,
};
pub use settings::{
    default_queue_path, default_settings_path, empty_settings, flush_app_settings,
    load_app_settings, load_play_queue, read_app_settings, save_app_settings, save_play_queue,
    write_json_atomic, SettingsLoad,
};
pub use trash::{
    choose_trash_location, encode_trash_path, trash_file, trash_info_body, TrashChoice, TrashKind,
    TrashLocation,
};
pub use types::*;
