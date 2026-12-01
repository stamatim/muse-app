use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use diesel::connection::SimpleConnection;
use diesel::SqliteConnection;
use muse_rekordbox::{read, Error, Reading};
use rbox::masterdb::establish_connection;
use tempfile::TempDir;

/// A folder of its own for each test, standing in for the user's home.
struct Home(TempDir);

impl Home {
    fn new() -> Self {
        Self(TempDir::new().unwrap())
    }

    fn path(&self, path: &str) -> PathBuf {
        self.0.path().join(path)
    }

    fn write(&self, path: &str, text: &str) {
        let path = self.path(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn read(&self) -> Result<Reading, Error> {
        read(self.0.path(), None)
    }

    fn paths(&self) -> Vec<String> {
        match self.read().unwrap() {
            Reading::Read { paths, .. } => paths,
            other => panic!("{other:?}"),
        }
    }
}

const DEFAULT: &str = "Library/Pioneer/rekordbox/master.db";
const OPTIONS: &str = "Library/Application Support/Pioneer/rekordboxAgent/storage/options.json";
const SETTINGS: &str = "Library/Application Support/Pioneer/rekordbox6/rekordbox3.settings";

/// Encrypted with rekordbox's key, like the real one. Still open, as if rekordbox were running.
fn database(path: &Path, files: &[(&str, i32)]) -> SqliteConnection {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut connection = establish_connection(path.to_str().unwrap()).unwrap();
    connection
        .batch_execute("CREATE TABLE djmdContent (ID TEXT PRIMARY KEY, FolderPath TEXT, rb_local_deleted INTEGER)")
        .unwrap();
    for (file, deleted) in files {
        add(&mut connection, file, *deleted);
    }
    connection
}

fn add(connection: &mut SqliteConnection, file: &str, deleted: i32) {
    connection
        .batch_execute(&format!(
            "INSERT INTO djmdContent VALUES (hex(randomblob(8)), '{}', {deleted})",
            file.replace('\'', "''")
        ))
        .unwrap();
}

/// Everything about a folder that a write could change.
fn state(folder: &Path) -> BTreeMap<PathBuf, (SystemTime, Vec<u8>)> {
    fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .map(|path| (path.clone(), (fs::metadata(&path).unwrap().modified().unwrap(), fs::read(&path).unwrap())))
        .collect()
}

#[test]
fn lists_the_files_rekordbox_has() {
    let home = Home::new();
    drop(database(
        &home.path(DEFAULT),
        &[
            ("/Users/dj/Vault/Library/Noor Hask - Ümlaut's.mp3", 0),
            ("/Users/dj/Music/a.aiff", 0),
            ("/Users/dj/Music/deleted.mp3", 1),
            ("soundcloud:tracks:1", 0),
        ],
    ));
    assert_eq!(
        home.paths(),
        ["/Users/dj/Music/a.aiff", "/Users/dj/Vault/Library/Noor Hask - Ümlaut's.mp3"]
    );
}

#[test]
fn skips_rows_without_a_file() {
    let home = Home::new();
    let mut db = database(&home.path(DEFAULT), &[]);
    db.batch_execute("INSERT INTO djmdContent VALUES ('1', NULL, 0)").unwrap();
    assert_eq!(home.paths(), Vec::<String>::new());
}

#[test]
fn never_touches_rekordboxs_files_even_while_it_runs() {
    let home = Home::new();
    let mut rekordbox = database(&home.path(DEFAULT), &[("/a.mp3", 0)]);
    add(&mut rekordbox, "/only in the write-ahead log.mp3", 0);
    let folder = home.path("Library/Pioneer/rekordbox");
    assert!(fs::metadata(folder.join("master.db-wal")).unwrap().len() > 0);
    let before = state(&folder);
    assert_eq!(home.paths(), ["/a.mp3", "/only in the write-ahead log.mp3"]);
    assert_eq!(state(&folder), before);
}

#[test]
fn reads_a_database_it_may_not_write_to_and_leaves_its_journal_mode_alone() {
    let home = Home::new();
    let path = home.path(DEFAULT);
    let mut db = database(&path, &[("/a.mp3", 0)]);
    db.batch_execute("PRAGMA journal_mode = DELETE").unwrap();
    drop(db);
    let mut permissions = fs::metadata(&path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&path, permissions).unwrap();
    let folder = home.path("Library/Pioneer/rekordbox");
    let before = state(&folder);
    assert_eq!(home.paths(), ["/a.mp3"]);
    assert_eq!(state(&folder), before);
}

#[test]
fn only_reads_again_after_a_change() {
    let home = Home::new();
    let mut db = database(&home.path(DEFAULT), &[("/a.mp3", 0)]);
    let Reading::Read { stamp, .. } = home.read().unwrap() else { panic!() };
    assert_eq!(read(home.0.path(), Some(&stamp)).unwrap(), Reading::Unchanged);
    add(&mut db, "/b.mp3", 0);
    let Reading::Read { paths, stamp: next } = read(home.0.path(), Some(&stamp)).unwrap() else { panic!() };
    assert_eq!(paths, ["/a.mp3", "/b.mp3"]);
    assert_ne!(next, stamp);
}

#[test]
fn is_absent_only_where_rekordbox_never_was() {
    let home = Home::new();
    assert_eq!(home.read().unwrap(), Reading::Absent);
    fs::create_dir_all(home.path("Library/Pioneer/rekordbox")).unwrap();
    assert!(matches!(home.read(), Err(Error::Missing(_))));
}

#[test]
fn settings_without_a_database_are_not_absence() {
    let home = Home::new();
    home.write(SETTINGS, "<PROPERTIES/>");
    assert!(matches!(home.read(), Err(Error::Missing(_))));
}

#[test]
fn follows_a_database_that_was_moved() {
    let home = Home::new();
    drop(database(&home.path(DEFAULT), &[("/old.mp3", 0)]));
    drop(database(&home.path("Drop & box/master.db"), &[("/new.mp3", 0)]));
    let moved = home.path("Drop & box");
    home.write(
        SETTINGS,
        &format!(
            r#"<?xml version="1.0"?><PROPERTIES><VALUE name="other" val="x"/><VALUE name="masterDbDirectory" val="{}"/></PROPERTIES>"#,
            moved.to_str().unwrap().replace('&', "&amp;")
        ),
    );
    assert_eq!(home.paths(), ["/new.mp3"]);
}

#[test]
fn follows_the_agents_options_and_joins_what_differs_from_the_settings() {
    let home = Home::new();
    drop(database(&home.path("a/master.db"), &[("/a.mp3", 0)]));
    drop(database(&home.path("b/master.db"), &[("/b.mp3", 0)]));
    let options = serde_json::json!({ "options": [["port", "1"], ["db-path", home.path("a/master.db")]] });
    home.write(OPTIONS, &options.to_string());
    assert_eq!(home.paths(), ["/a.mp3"]);
    home.write(
        SETTINGS,
        &format!(
            r#"<PROPERTIES><VALUE name="masterDbDirectory" val="{}"/></PROPERTIES>"#,
            home.path("b").display()
        ),
    );
    assert_eq!(home.paths(), ["/a.mp3", "/b.mp3"]);
}

#[test]
fn a_configured_database_that_is_missing_is_an_error_and_not_an_empty_list() {
    let home = Home::new();
    drop(database(&home.path(DEFAULT), &[("/old.mp3", 0)]));
    home.write(
        SETTINGS,
        r#"<PROPERTIES><VALUE name="masterDbDirectory" val="/Volumes/Unplugged"/></PROPERTIES>"#,
    );
    assert!(matches!(home.read(), Err(Error::Missing(_))));
}

#[test]
fn damaged_settings_are_an_error() {
    let home = Home::new();
    drop(database(&home.path(DEFAULT), &[]));
    home.write(SETTINGS, "<PROPERTIES><VALUE name=");
    assert!(matches!(home.read(), Err(Error::Settings(_))));
    fs::remove_file(home.path(SETTINGS)).unwrap();
    home.write(OPTIONS, "{");
    assert!(matches!(home.read(), Err(Error::Settings(_))));
}

#[test]
fn a_database_with_another_key_or_shape_is_an_error() {
    let home = Home::new();
    home.write(DEFAULT, "");
    assert!(matches!(home.read(), Err(Error::Database(_))));
    home.write(DEFAULT, &"not a database ".repeat(1000));
    assert!(matches!(home.read(), Err(Error::Database(_))));
    fs::remove_file(home.path(DEFAULT)).unwrap();
    let mut db = establish_connection(home.path(DEFAULT).to_str().unwrap()).unwrap();
    db.batch_execute("CREATE TABLE somethingNew (ID TEXT)").unwrap();
    assert!(matches!(home.read(), Err(Error::Database(_))));
}

#[test]
fn leaves_no_copies_behind() {
    let home = Home::new();
    let temp = home.path("tmp");
    fs::create_dir(&temp).unwrap();
    drop(database(&home.path(DEFAULT), &[("/a.mp3", 0)]));
    // Other tests share the process, so only look at what one read in a process of its own leaves.
    let output = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "lists_the_files_rekordbox_has"])
        .env("TMPDIR", &temp)
        .output()
        .unwrap();
    assert!(output.status.success());
    assert_eq!(fs::read_dir(&temp).unwrap().count(), 0);
}
