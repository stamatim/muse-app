//! Open a real on-disk v1 `cache.sqlite` and migrate it in place.

use muse_domain::{migrate_cache, read_schema_version, IndexCache, SCHEMA_VERSION};
use rusqlite::Connection;
use std::fs;
use std::path::Path;
use tempfile::tempdir;

#[test]
fn migrates_the_committed_v1_fixture_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v1-unversioned.sqlite"),
        &path,
    )
    .unwrap();
    let cache = IndexCache::open_existing(&path).unwrap();
    assert_eq!(cache.schema_version, SCHEMA_VERSION);
    let row = cache.by_path("/vault/inbox/night.wav").unwrap().unwrap();
    assert_eq!(row.title.as_deref(), Some("Night Bus"));
    assert_eq!(row.artist.as_deref(), Some("Dusk"));
    assert_eq!(row.bpm, None);
}

#[test]
fn migrates_a_real_v1_sqlite_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("cache.sqlite");
    {
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("fixtures/v1-unversioned.sql"))
            .unwrap();
        assert_eq!(read_schema_version(&db).unwrap(), 1);
    }
    assert!(path.is_file());
    assert!(fs::metadata(&path).unwrap().len() > 0);

    let cache = IndexCache::open_existing(&path).unwrap();
    assert_eq!(cache.schema_version, SCHEMA_VERSION);
    let row = cache.by_path("/vault/inbox/night.wav").unwrap().unwrap();
    assert_eq!(row.title.as_deref(), Some("Night Bus"));
    assert_eq!(row.bpm, None);
    assert!(!row.bpm_user_edited);

    let db = Connection::open(&path).unwrap();
    assert_eq!(read_schema_version(&db).unwrap(), SCHEMA_VERSION);
    migrate_cache(&db).unwrap();
    assert_eq!(read_schema_version(&db).unwrap(), SCHEMA_VERSION);
}
