//! Where rekordbox keeps its database. Its settings can move it, so those come first.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use quick_xml::events::Event;
use quick_xml::Reader;

use crate::Error;

const DATABASE: &str = "master.db";

fn read_if_there(path: &Path) -> Result<Option<String>, Error> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(None),
        Err(error) => Err(Error::file(path, error)),
    }
}

/// Unlike `Path::exists`, a folder that may not be looked into is an error and not a "no".
fn is_there(path: &Path) -> Result<bool, Error> {
    match fs::metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(false),
        Err(error) => Err(Error::file(path, error)),
    }
}

/// `<VALUE name="masterDbDirectory" val="/Users/…"/>` in `rekordbox3.settings`.
fn from_settings(path: &Path) -> Result<Option<PathBuf>, Error> {
    let Some(text) = read_if_there(path)? else {
        return Ok(None);
    };
    let failed = |cause: &dyn std::fmt::Display| Error::Settings(cause.to_string());
    let mut reader = Reader::from_str(&text);
    let mut found = None;
    loop {
        match reader.read_event().map_err(|error| failed(&error))? {
            Event::Start(tag) | Event::Empty(tag) if tag.name().as_ref() == b"VALUE" => {
                let value = |name: &str| -> Result<Option<String>, Error> {
                    let attribute = tag.try_get_attribute(name).map_err(|error| failed(&error))?;
                    attribute
                        .map(|found| found.unescape_value().map(String::from).map_err(|error| failed(&error)))
                        .transpose()
                };
                if value("name")?.as_deref() == Some("masterDbDirectory") {
                    found = value("val")?.map(PathBuf::from).filter(|dir| dir.is_absolute()).or(found);
                }
            }
            Event::Eof => return Ok(found.map(|dir| dir.join(DATABASE))),
            _ => {}
        }
    }
}

/// `["db-path", "/Users/…/master.db"]` in the agent's `options.json`.
fn from_options(path: &Path) -> Result<Option<PathBuf>, Error> {
    let Some(text) = read_if_there(path)? else {
        return Ok(None);
    };
    let json: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| Error::Settings(error.to_string()))?;
    let database = json["options"].as_array().into_iter().flatten().find_map(|option| {
        (option[0] == "db-path").then(|| option[1].as_str()).flatten().map(PathBuf::from)
    });
    Ok(database.filter(|path| path.is_absolute()))
}

/// Every database rekordbox is set up to use. Empty when it never was.
pub fn databases(home: &Path) -> Result<Vec<PathBuf>, Error> {
    let support = home.join("Library/Application Support/Pioneer");
    // Version 7 may keep its settings in a folder of its own.
    let settings = ["rekordbox6", "rekordbox7"].map(|version| support.join(version).join("rekordbox3.settings"));
    let options = support.join("rekordboxAgent/storage/options.json");
    let defaults = [home.join("Library/Pioneer/rekordbox"), support.join("rekordbox")];

    let mut configured: Vec<PathBuf> = Vec::new();
    for path in &settings {
        configured.extend(from_settings(path)?);
    }
    configured.extend(from_options(&options)?);
    configured.sort();
    configured.dedup();
    // It may be on a drive that isn't connected, which is not the same as having no tracks.
    for database in &configured {
        if !is_there(database)? {
            return Err(Error::Missing(database.display().to_string()));
        }
    }
    if !configured.is_empty() {
        return Ok(configured);
    }

    for folder in &defaults {
        let database = folder.join(DATABASE);
        if is_there(&database)? {
            return Ok(vec![database]);
        }
    }
    // Traces of rekordbox with no database where it should be are no proof that it has no tracks.
    for trace in settings.iter().chain([&options]).chain(&defaults) {
        if is_there(trace)? {
            return Err(Error::Missing(defaults[0].join(DATABASE).display().to_string()));
        }
    }
    Ok(Vec::new())
}
