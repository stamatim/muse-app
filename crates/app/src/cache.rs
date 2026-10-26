//! Read-only adapter for `{vault}/.muse/cache.sqlite`.
//!
//! Current Muse writes schema v1 (`fields` JSON). The spike brief asked for
//! schema v2 (`bpm` / `musical_key` columns). This reader accepts both: a
//! dedicated column wins, then `fields.bpm` / `fields.musical_key` /
//! `fields.key`.

use std::collections::HashSet;
use std::path::Path;

use rusqlite::{types::ValueRef, Connection, OpenFlags};

use crate::tracks::Track;

#[derive(Debug)]
pub enum CacheError {
    Open(rusqlite::Error),
    Query(rusqlite::Error),
    MissingTable,
}

impl std::fmt::Display for CacheError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Open(err) => write!(f, "could not open cache: {err}"),
            Self::Query(err) => write!(f, "could not read tracks: {err}"),
            Self::MissingTable => write!(f, "cache has no tracks table"),
        }
    }
}

impl std::error::Error for CacheError {}

pub fn load_tracks(path: &Path) -> Result<Vec<Track>, CacheError> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(CacheError::Open)?;
    load_tracks_from(&db)
}

pub fn load_tracks_from(db: &Connection) -> Result<Vec<Track>, CacheError> {
    let columns = table_columns(db)?;
    if !columns.contains("path") {
        return Err(CacheError::MissingTable);
    }

    let mut sql = String::from(
        "SELECT path, title, artist, album, duration_secs, format, sample_rate, bits_per_sample, codec",
    );
    let has_bpm = columns.contains("bpm");
    let has_key = columns.contains("musical_key");
    let has_fields = columns.contains("fields");
    if has_bpm {
        sql.push_str(", bpm");
    }
    if has_key {
        sql.push_str(", musical_key");
    }
    if has_fields {
        sql.push_str(", fields");
    }
    sql.push_str(" FROM tracks ORDER BY artist COLLATE NOCASE, title COLLATE NOCASE, path");

    let mut stmt = db.prepare(&sql).map_err(CacheError::Query)?;
    let mut rows = stmt.query([]).map_err(CacheError::Query)?;
    let mut tracks = Vec::new();
    while let Some(row) = rows.next().map_err(CacheError::Query)? {
        let mut idx = 0;
        let path = row.get::<_, String>(idx).unwrap_or_default();
        idx += 1;
        let title = optional_text(row.get_ref(idx).ok());
        idx += 1;
        let artist = optional_text(row.get_ref(idx).ok());
        idx += 1;
        let album = optional_text(row.get_ref(idx).ok());
        idx += 1;
        let duration_secs = row.get::<_, f64>(idx).unwrap_or(0.0);
        idx += 1;
        let format = row.get::<_, String>(idx).unwrap_or_default();
        idx += 1;
        let sample_rate = row.get::<_, i64>(idx).unwrap_or(0);
        idx += 1;
        let bits_per_sample = row.get::<_, i64>(idx).unwrap_or(0);
        idx += 1;
        let codec = row.get::<_, String>(idx).unwrap_or_default();
        idx += 1;
        let mut bpm = if has_bpm {
            let value = optional_f64(row.get_ref(idx).ok());
            idx += 1;
            value
        } else {
            None
        };
        let mut musical_key = if has_key {
            let value = optional_text(row.get_ref(idx).ok());
            idx += 1;
            value
        } else {
            None
        };
        if has_fields {
            if let Some(fields) = parse_fields(optional_text(row.get_ref(idx).ok()).as_deref()) {
                if bpm.is_none() {
                    bpm = fields.bpm;
                }
                if musical_key.is_none() {
                    musical_key = fields.key;
                }
            }
        }
        tracks.push(Track::from_parts(
            path,
            title,
            artist,
            album,
            bpm,
            musical_key,
            duration_secs,
            format,
            sample_rate,
            bits_per_sample,
            codec,
        ));
    }
    Ok(tracks)
}

struct FieldMeta {
    bpm: Option<f64>,
    key: Option<String>,
}

fn parse_fields(raw: Option<&str>) -> Option<FieldMeta> {
    let raw = raw?;
    let value: serde_json::Value = serde_json::from_str(raw).ok()?;
    let obj = value.as_object()?;
    let bpm = obj.get("bpm").and_then(|v| match v {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::String(s) => s.parse().ok(),
        _ => None,
    });
    let key = ["musical_key", "key", "camelot"]
        .into_iter()
        .find_map(|name| obj.get(name).and_then(|v| v.as_str()).map(str::to_string))
        .filter(|s| !s.trim().is_empty());
    Some(FieldMeta { bpm, key })
}

fn table_columns(db: &Connection) -> Result<HashSet<String>, CacheError> {
    let mut stmt = db
        .prepare("SELECT name FROM pragma_table_info('tracks')")
        .map_err(CacheError::Query)?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(CacheError::Query)?;
    let mut columns = HashSet::new();
    for row in rows {
        columns.insert(row.map_err(CacheError::Query)?);
    }
    Ok(columns)
}

fn optional_text(value: Option<ValueRef<'_>>) -> Option<String> {
    match value? {
        ValueRef::Null => None,
        ValueRef::Text(bytes) => std::str::from_utf8(bytes).ok().map(|s| s.to_string()),
        ValueRef::Integer(n) => Some(n.to_string()),
        ValueRef::Real(n) => Some(n.to_string()),
        ValueRef::Blob(_) => None,
    }
    .filter(|s| !s.is_empty())
}

fn optional_f64(value: Option<ValueRef<'_>>) -> Option<f64> {
    match value? {
        ValueRef::Null => None,
        ValueRef::Real(n) => Some(n),
        ValueRef::Integer(n) => Some(n as f64),
        ValueRef::Text(bytes) => std::str::from_utf8(bytes).ok()?.parse().ok(),
        ValueRef::Blob(_) => None,
    }
    .filter(|n| n.is_finite() && *n > 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn reads_v1_fields_json_and_v2_columns() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE tracks (
                path TEXT PRIMARY KEY,
                title TEXT,
                artist TEXT,
                album TEXT,
                duration_secs REAL NOT NULL,
                format TEXT NOT NULL,
                sample_rate INTEGER NOT NULL,
                bits_per_sample INTEGER NOT NULL,
                codec TEXT NOT NULL,
                fields TEXT NOT NULL
            );
            INSERT INTO tracks VALUES (
                '/a.flac', 'Alpha', 'Autechre', 'Amber', 125.2, 'flac', 44100, 24, 'flac',
                '{\"bpm\":\"128\",\"key\":\"Am\"}'
            );",
        )
        .unwrap();
        let v1 = load_tracks_from(&db).unwrap();
        assert_eq!(v1[0].title, "Alpha");
        assert_eq!(v1[0].bpm, Some(128.0));
        assert_eq!(v1[0].key_label(), "8A");

        db.execute_batch(
            "ALTER TABLE tracks ADD COLUMN bpm REAL;
             ALTER TABLE tracks ADD COLUMN musical_key TEXT;
             UPDATE tracks SET bpm = 140, musical_key = 'F#m', fields = '{}';",
        )
        .unwrap();
        let v2 = load_tracks_from(&db).unwrap();
        assert_eq!(v2[0].bpm, Some(140.0));
        assert_eq!(v2[0].key_label(), "11A");
    }
}
