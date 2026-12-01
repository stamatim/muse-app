//! A private copy of a database that rekordbox may be using right now.

use std::ffi::OsString;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::{Duration, UNIX_EPOCH};

use tempfile::TempDir;

use crate::Error;

/// The database, and the files that hold what isn't in it yet.
const SUFFIXES: [&str; 3] = ["", "-wal", "-journal"];

const ATTEMPTS: u32 = 5;
const PAUSE: Duration = Duration::from_millis(150);

pub struct Snapshot {
    folder: TempDir,
    pub stamp: String,
}

fn beside(database: &Path, suffix: &str) -> PathBuf {
    let mut name = OsString::from(database);
    name.push(suffix);
    name.into()
}

/// A copy gets the original's permissions, and SQLite has to write to it.
fn make_writable(copy: &Path) -> std::io::Result<()> {
    let mut permissions = fs::metadata(copy)?.permissions();
    #[allow(clippy::permissions_set_readonly_false)] // In a folder only this user can open.
    permissions.set_readonly(false);
    fs::set_permissions(copy, permissions)
}

/// Changes whenever any of the files does.
fn stamp(database: &Path) -> Result<String, Error> {
    let mut stamp = database.display().to_string();
    for suffix in SUFFIXES {
        let path = beside(database, suffix);
        match fs::metadata(&path) {
            Ok(info) => {
                let modified = info.modified().map_err(|error| Error::file(&path, error))?;
                let nanos = modified.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_nanos());
                stamp.push_str(&format!(" {suffix}:{}:{nanos}", info.len()));
            }
            Err(error) if error.kind() == ErrorKind::NotFound && !suffix.is_empty() => {}
            Err(error) => return Err(Error::file(&path, error)),
        }
    }
    Ok(stamp)
}

pub fn stamp_all(databases: &[PathBuf]) -> Result<String, Error> {
    let stamps: Result<Vec<String>, Error> = databases.iter().map(|database| stamp(database)).collect();
    Ok(stamps?.join("\n"))
}

impl Snapshot {
    /// Copies of one moment: files that changed meanwhile are copied again.
    pub fn take(database: &Path) -> Result<Self, Error> {
        for attempt in 0..ATTEMPTS {
            if attempt > 0 {
                sleep(PAUSE);
            }
            let before = stamp(database)?;
            let folder = tempfile::Builder::new()
                .prefix("muse-rekordbox-")
                .tempdir()
                .map_err(|error| Error::file(database, error))?;
            let copied = SUFFIXES.iter().try_for_each(|suffix| {
                let path = beside(database, suffix);
                let copy = beside(&folder.path().join("copy.db"), suffix);
                match fs::copy(&path, &copy).and_then(|_| make_writable(&copy)) {
                    Ok(()) => Ok(()),
                    Err(error) if error.kind() == ErrorKind::NotFound && !suffix.is_empty() => Ok(()),
                    Err(error) => Err(Error::file(&path, error)),
                }
            });
            if stamp(database)? == before {
                copied?;
                return Ok(Self { folder, stamp: before });
            }
        }
        Err(Error::Busy)
    }

    pub fn database(&self) -> PathBuf {
        self.folder.path().join("copy.db")
    }
}
