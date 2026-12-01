//! Reads which files rekordbox has in its collection. rekordbox's own files are only ever copied:
//! the database is opened from a private copy, so not even a lock or a `-shm` file is left beside it.

mod locate;
mod snapshot;

use std::collections::BTreeSet;
use std::path::Path;

use diesel::prelude::*;
use rbox::masterdb::{dsl::djmdContent, establish_connection, schema::djmdContent as content};

use snapshot::Snapshot;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{path}: {cause}")]
    File { path: String, cause: String },
    #[error("rekordbox is set up, but its database isn’t at {0}")]
    Missing(String),
    #[error("rekordbox’s settings can’t be read: {0}")]
    Settings(String),
    #[error("rekordbox’s database kept changing while it was copied")]
    Busy,
    #[error("rekordbox’s database can’t be read: {0}")]
    Database(String),
}

impl Error {
    pub(crate) fn file(path: &Path, cause: impl std::fmt::Display) -> Self {
        Error::File {
            path: path.display().to_string(),
            cause: cause.to_string(),
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Reading {
    /// rekordbox has never been set up for this user.
    Absent,
    /// Nothing has changed since the stamp that was passed in.
    Unchanged,
    Read {
        /// Pass it to the next `read`.
        stamp: String,
        /// Absolute, sorted. Streaming tracks have no file, so they aren't here.
        paths: Vec<String>,
    },
}

/// What rekordbox has, for the user whose home folder this is.
pub fn read(home: &Path, since: Option<&str>) -> Result<Reading, Error> {
    let databases = locate::databases(home)?;
    if databases.is_empty() {
        return Ok(Reading::Absent);
    }
    if since.is_some_and(|since| snapshot::stamp_all(&databases).is_ok_and(|now| now == since)) {
        return Ok(Reading::Unchanged);
    }
    let mut stamps = Vec::new();
    let mut paths = BTreeSet::new();
    for database in &databases {
        let snapshot = Snapshot::take(database)?;
        paths.extend(files_in(&snapshot)?);
        stamps.push(snapshot.stamp);
    }
    Ok(Reading::Read {
        stamp: stamps.join("\n"),
        paths: paths.into_iter().collect(),
    })
}

fn files_in(snapshot: &Snapshot) -> Result<Vec<String>, Error> {
    let failed = |cause: &dyn std::fmt::Display| Error::Database(cause.to_string());
    let path = snapshot.database();
    let path = path.to_str().ok_or_else(|| failed(&"its path is not UTF-8"))?;
    let mut connection = establish_connection(path).map_err(|error| failed(&error))?;
    let rows: Vec<Option<String>> = djmdContent
        // Deleted here, and waiting for the cloud to hear of it.
        .filter(content::rb_local_deleted.eq(0))
        .select(content::folder_path)
        .load(&mut connection)
        .map_err(|error| failed(&error))?;
    Ok(rows.into_iter().flatten().filter(|path| path.starts_with('/')).collect())
}
