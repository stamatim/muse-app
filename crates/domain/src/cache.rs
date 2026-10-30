use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OpenFlags};

use crate::error::DomainError;
use crate::types::{Room, SortDir, TrackQuery, TrackRecord, TrackSort};

/// Unversioned vaults created before this table are treated as version 1.
pub const SCHEMA_VERSION: i32 = 2;

const SCHEMA_V1: &str = "
CREATE TABLE IF NOT EXISTS tracks (
  path TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  format TEXT NOT NULL,
  room TEXT NOT NULL,
  processed INTEGER NOT NULL,
  keeper INTEGER NOT NULL,
  playable INTEGER NOT NULL,
  unplayable_reason TEXT,
  title TEXT,
  artist TEXT,
  album_artist TEXT,
  album TEXT,
  date TEXT,
  track_number TEXT,
  genres TEXT,
  remixer TEXT,
  label TEXT,
  has_cover INTEGER NOT NULL,
  receipt TEXT,
  source TEXT,
  duration_secs REAL NOT NULL,
  sample_rate INTEGER NOT NULL,
  channels INTEGER NOT NULL,
  bits_per_sample INTEGER NOT NULL,
  codec TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  pcm_sha256 TEXT,
  fields TEXT NOT NULL,
  mtime_ms REAL NOT NULL,
  size INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tracks_identity ON tracks(identity);
CREATE INDEX IF NOT EXISTS tracks_room ON tracks(room);
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
";

/// List/player columns. Fingerprint JSON and custom fields stay off this path.
pub const LIST_COLUMNS: &str = "\
path, identity, format, room, processed, keeper, playable, unplayable_reason, \
title, artist, album_artist, album, date, track_number, genres, remixer, label, \
bpm, musical_key, bpm_user_edited, key_user_edited, has_cover, receipt, source, \
duration_secs, sample_rate, channels, bits_per_sample, codec, mtime_ms, size";

fn table_exists(db: &Connection, table: &str) -> Result<bool, DomainError> {
    let name: Option<String> = db
        .query_row(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1",
            params![table],
            |row| row.get(0),
        )
        .optional_row()?;
    Ok(name.is_some())
}

fn column_names(db: &Connection, table: &str) -> Result<Vec<String>, DomainError> {
    let mut stmt = db.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    let mut names = Vec::new();
    for row in rows {
        names.push(row?);
    }
    Ok(names)
}

fn add_column_if_missing(
    db: &Connection,
    table: &str,
    name: &str,
    decl: &str,
) -> Result<(), DomainError> {
    if !table_exists(db, table)? {
        return Ok(());
    }
    if column_names(db, table)?
        .iter()
        .any(|existing| existing == name)
    {
        return Ok(());
    }
    db.execute(&format!("ALTER TABLE {table} ADD COLUMN {name} {decl}"), [])?;
    Ok(())
}

pub fn read_schema_version(db: &Connection) -> Result<i32, DomainError> {
    if !table_exists(db, "schema_meta")? {
        return Ok(if table_exists(db, "tracks")? { 1 } else { 0 });
    }
    let value: Option<String> = db
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'version'",
            [],
            |row| row.get(0),
        )
        .optional_row()?;
    let parsed = value
        .and_then(|raw| raw.parse::<i32>().ok())
        .filter(|n| *n > 0);
    Ok(parsed.unwrap_or(if table_exists(db, "tracks")? { 1 } else { 0 }))
}

fn write_schema_version(db: &Connection, version: i32) -> Result<(), DomainError> {
    db.execute(
        "INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', ?1)",
        params![version.to_string()],
    )?;
    Ok(())
}

/// Idempotent: v1 CREATE is IF NOT EXISTS; later versions only ADD missing columns.
pub fn migrate_cache(db: &Connection) -> Result<i32, DomainError> {
    db.execute_batch(SCHEMA_V1)?;
    for (name, decl) in [
        ("bpm", "REAL"),
        ("musical_key", "TEXT"),
        ("bpm_user_edited", "INTEGER NOT NULL DEFAULT 0"),
        ("key_user_edited", "INTEGER NOT NULL DEFAULT 0"),
    ] {
        add_column_if_missing(db, "tracks", name, decl)?;
    }
    write_schema_version(db, SCHEMA_VERSION)?;
    Ok(SCHEMA_VERSION)
}

trait OptionalRow<T> {
    fn optional_row(self) -> Result<Option<T>, DomainError>;
}

impl<T> OptionalRow<T> for Result<T, rusqlite::Error> {
    fn optional_row(self) -> Result<Option<T>, DomainError> {
        match self {
            Ok(value) => Ok(Some(value)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }
}

fn parse_json_vec(raw: Option<String>) -> Vec<u32> {
    raw.filter(|value| !value.is_empty())
        .and_then(|value| serde_json::from_str::<Vec<f64>>(&value).ok())
        .map(|values| values.into_iter().map(|n| n as u32).collect())
        .unwrap_or_default()
}

fn parse_json_map(raw: Option<String>) -> BTreeMap<String, String> {
    raw.filter(|value| !value.is_empty())
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default()
}

fn bool_from_int(value: Option<i64>) -> bool {
    value.unwrap_or(0) != 0
}

fn to_record(row: &rusqlite::Row<'_>, list: bool) -> Result<TrackRecord, rusqlite::Error> {
    let room_raw: String = row.get("room")?;
    Ok(TrackRecord {
        identity: row.get("identity")?,
        path: row.get("path")?,
        format: row.get("format")?,
        room: Room::parse(&room_raw).unwrap_or(Room::Inbox),
        processed: bool_from_int(row.get("processed")?),
        keeper: bool_from_int(row.get("keeper")?),
        playable: bool_from_int(row.get("playable")?),
        unplayable_reason: row.get("unplayable_reason")?,
        title: row.get("title")?,
        artist: row.get("artist")?,
        album_artist: row.get("album_artist")?,
        album: row.get("album")?,
        date: row.get("date")?,
        track_number: row.get("track_number")?,
        genres: row.get("genres")?,
        remixer: row.get("remixer")?,
        label: row.get("label")?,
        has_cover: bool_from_int(row.get("has_cover")?),
        bpm: row.get("bpm")?,
        musical_key: row.get("musical_key")?,
        bpm_user_edited: bool_from_int(row.get("bpm_user_edited").ok()),
        key_user_edited: bool_from_int(row.get("key_user_edited").ok()),
        receipt: row.get("receipt")?,
        source: row.get("source")?,
        duration_secs: row.get("duration_secs")?,
        sample_rate: row.get::<_, i64>("sample_rate")? as u32,
        channels: row.get::<_, i64>("channels")? as u32,
        bits_per_sample: row.get::<_, i64>("bits_per_sample")? as u32,
        codec: row.get("codec")?,
        fingerprint: if list {
            Vec::new()
        } else {
            parse_json_vec(row.get("fingerprint")?)
        },
        pcm_sha256: if list { None } else { row.get("pcm_sha256")? },
        fields: if list {
            BTreeMap::new()
        } else {
            parse_json_map(row.get("fields")?)
        },
        mtime_ms: row.get("mtime_ms")?,
        size: row.get("size")?,
    })
}

fn sort_sql(sort: TrackSort, dir: SortDir) -> String {
    let dir = dir.as_sql();
    match sort {
        TrackSort::Artist => format!("artist COLLATE NOCASE {dir}"),
        TrackSort::Title => format!("title COLLATE NOCASE {dir}"),
        TrackSort::Album => format!("album COLLATE NOCASE {dir}"),
        TrackSort::Duration => format!("duration_secs {dir}"),
        // Nulls stay last in both directions; only the value reverses.
        TrackSort::Bpm => format!("CASE WHEN bpm IS NULL THEN 1 ELSE 0 END, bpm {dir}"),
        TrackSort::Key => format!(
            "\
CASE WHEN musical_key IS NULL OR musical_key = '' THEN 1 ELSE 0 END, \
CAST(substr(musical_key, 1, length(musical_key) - 1) AS INTEGER) {dir}, \
substr(musical_key, -1) {dir}"
        ),
        TrackSort::Format => format!("format COLLATE NOCASE {dir}"),
        TrackSort::SampleRate => format!("sample_rate {dir}"),
        TrackSort::Source => format!("source COLLATE NOCASE {dir}"),
        TrackSort::Path => format!("path COLLATE NOCASE {dir}"),
    }
}

fn room_clause(view: Room) -> &'static str {
    if view == Room::Collection {
        "room IN ('collection', 'dj')"
    } else {
        "room = ?1"
    }
}

fn like_needle(value: &str) -> String {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

pub struct IndexCache {
    db: Mutex<Connection>,
    pub schema_version: i32,
}

impl IndexCache {
    pub fn new(db: Connection) -> Result<Self, DomainError> {
        let schema_version = migrate_cache(&db)?;
        Ok(Self {
            db: Mutex::new(db),
            schema_version,
        })
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self, DomainError> {
        let path = path.as_ref();
        if let Some(parent) = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            crate::fs::mkdirp(parent)?;
        }
        let db = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
        )
        .map_err(|error| DomainError::FileIo {
            op: "open cache",
            path: path.display().to_string(),
            cause: error.to_string(),
        })?;
        Self::new(db)
    }

    /// Open an existing file for read+write (migrate) without creating a new database.
    pub fn open_existing(path: impl AsRef<Path>) -> Result<Self, DomainError> {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        Self::new(db)
    }

    pub fn memory() -> Result<Self, DomainError> {
        Self::new(Connection::open_in_memory()?)
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, DomainError> {
        self.db.lock().map_err(|_| DomainError::FileIo {
            op: "lock",
            path: "cache.sqlite".into(),
            cause: "cache lock poisoned".into(),
        })
    }

    pub fn clear(&self) -> Result<(), DomainError> {
        self.lock()?.execute("DELETE FROM tracks", [])?;
        Ok(())
    }

    pub fn replace_all(&self, tracks: &[TrackRecord]) -> Result<(), DomainError> {
        let mut db = self.lock()?;
        let tx = db.transaction()?;
        tx.execute("DELETE FROM tracks", [])?;
        for track in tracks {
            upsert_on(&tx, track)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn upsert(&self, track: &TrackRecord) -> Result<(), DomainError> {
        upsert_on(&*self.lock()?, track)
    }

    pub fn remove_path(&self, path: &str) -> Result<(), DomainError> {
        self.lock()?
            .execute("DELETE FROM tracks WHERE path = ?1", params![path])?;
        Ok(())
    }

    pub fn by_path(&self, path: &str) -> Result<Option<TrackRecord>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare("SELECT * FROM tracks WHERE path = ?1")?;
        match stmt.query_row(params![path], |row| to_record(row, false)) {
            Ok(track) => Ok(Some(track)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn by_identity(&self, identity: &str) -> Result<Vec<TrackRecord>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare("SELECT * FROM tracks WHERE identity = ?1")?;
        map_tracks(&mut stmt, params![identity], false)
    }

    pub fn all(&self) -> Result<Vec<TrackRecord>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare("SELECT * FROM tracks ORDER BY artist, title, path")?;
        map_tracks(&mut stmt, [], false)
    }

    pub fn all_list(&self) -> Result<Vec<TrackRecord>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare(&format!(
            "SELECT {LIST_COLUMNS} FROM tracks ORDER BY artist, title, path"
        ))?;
        map_tracks(&mut stmt, [], true)
    }

    pub fn paths(&self) -> Result<std::collections::HashSet<String>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare("SELECT path FROM tracks")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut set = std::collections::HashSet::new();
        for row in rows {
            set.insert(row?);
        }
        Ok(set)
    }

    pub fn playable_paths(&self) -> Result<std::collections::HashSet<String>, DomainError> {
        let db = self.lock()?;
        let mut stmt = db.prepare("SELECT path FROM tracks WHERE playable = 1")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut set = std::collections::HashSet::new();
        for row in rows {
            set.insert(row?);
        }
        Ok(set)
    }

    pub fn count_for_view(&self, view: Room) -> Result<i64, DomainError> {
        let db = self.lock()?;
        let sql = format!(
            "SELECT COUNT(*) AS n FROM tracks WHERE {}",
            room_clause(view)
        );
        let count = if view == Room::Collection {
            db.query_row(&sql, [], |row| row.get(0))?
        } else {
            db.query_row(&sql, params![view.as_str()], |row| row.get(0))?
        };
        Ok(count)
    }

    pub fn for_view(&self, view: Room, query: TrackQuery) -> Result<Vec<TrackRecord>, DomainError> {
        let sort_by = query.sort_by.unwrap_or(TrackSort::Artist);
        let needle = query
            .search
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let search_sql = if needle.is_some() {
            "AND (
          IFNULL(title, '') LIKE :q ESCAPE '\\' OR
          IFNULL(artist, '') LIKE :q ESCAPE '\\' OR
          IFNULL(album, '') LIKE :q ESCAPE '\\' OR
          IFNULL(source, '') LIKE :q ESCAPE '\\' OR
          path LIKE :q ESCAPE '\\'
        )"
        } else {
            ""
        };
        let room_sql = if view == Room::Collection {
            "room IN ('collection', 'dj')"
        } else {
            "room = :room"
        };
        let sql = format!(
            "SELECT {LIST_COLUMNS} FROM tracks WHERE {room_sql} {search_sql} ORDER BY {}, title COLLATE NOCASE ASC, path ASC",
            sort_sql(sort_by, query.sort_dir)
        );
        let db = self.lock()?;
        let mut stmt = db.prepare(&sql)?;
        match (view == Room::Collection, needle) {
            (true, Some(needle)) => map_tracks(
                &mut stmt,
                rusqlite::named_params! { ":q": like_needle(needle) },
                true,
            ),
            (true, None) => map_tracks(&mut stmt, [], true),
            (false, Some(needle)) => map_tracks(
                &mut stmt,
                rusqlite::named_params! { ":room": view.as_str(), ":q": like_needle(needle) },
                true,
            ),
            (false, None) => map_tracks(
                &mut stmt,
                rusqlite::named_params! { ":room": view.as_str() },
                true,
            ),
        }
    }
}

fn map_tracks(
    stmt: &mut rusqlite::Statement<'_>,
    params: impl rusqlite::Params,
    list: bool,
) -> Result<Vec<TrackRecord>, DomainError> {
    let rows = stmt.query_map(params, |row| to_record(row, list))?;
    let mut tracks = Vec::new();
    for row in rows {
        tracks.push(row?);
    }
    Ok(tracks)
}

fn upsert_on(db: &Connection, track: &TrackRecord) -> Result<(), DomainError> {
    db.execute(
        "INSERT OR REPLACE INTO tracks (
        path, identity, format, room, processed, keeper, playable, unplayable_reason,
        title, artist, album_artist, album, date, track_number, genres, remixer, label,
        bpm, musical_key, bpm_user_edited, key_user_edited,
        has_cover, receipt, source, duration_secs, sample_rate, channels, bits_per_sample,
        codec, fingerprint, pcm_sha256, fields, mtime_ms, size
      ) VALUES (
        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
        ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
        ?18, ?19, ?20, ?21,
        ?22, ?23, ?24, ?25, ?26, ?27, ?28,
        ?29, ?30, ?31, ?32, ?33, ?34
      )",
        params![
            track.path,
            track.identity,
            track.format,
            track.room.as_str(),
            i64::from(track.processed),
            i64::from(track.keeper),
            i64::from(track.playable),
            track.unplayable_reason,
            track.title,
            track.artist,
            track.album_artist,
            track.album,
            track.date,
            track.track_number,
            track.genres,
            track.remixer,
            track.label,
            track.bpm,
            track.musical_key,
            i64::from(track.bpm_user_edited),
            i64::from(track.key_user_edited),
            i64::from(track.has_cover),
            track.receipt,
            track.source,
            track.duration_secs,
            track.sample_rate as i64,
            track.channels as i64,
            track.bits_per_sample as i64,
            track.codec,
            serde_json::to_string(&track.fingerprint)?,
            track.pcm_sha256,
            serde_json::to_string(&track.fields)?,
            track.mtime_ms,
            track.size,
        ],
    )?;
    Ok(())
}

#[cfg(test)]
pub(crate) fn sample_track(path: &str, room: Room) -> TrackRecord {
    TrackRecord {
        identity: path.into(),
        path: path.into(),
        format: "wav".into(),
        room,
        processed: room != Room::Inbox,
        keeper: true,
        playable: true,
        unplayable_reason: None,
        title: Some("Title".into()),
        artist: Some("Artist".into()),
        album_artist: None,
        album: None,
        date: None,
        track_number: None,
        genres: None,
        remixer: None,
        label: None,
        has_cover: false,
        bpm: None,
        musical_key: None,
        bpm_user_edited: false,
        key_user_edited: false,
        receipt: None,
        source: None,
        duration_secs: 180.0,
        sample_rate: 44100,
        channels: 2,
        bits_per_sample: 16,
        codec: "pcm".into(),
        fingerprint: Vec::new(),
        pcm_sha256: None,
        fields: BTreeMap::new(),
        mtime_ms: 1.0,
        size: 100,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_and_sort_run_in_sql() {
        let cache = IndexCache::memory().unwrap();
        cache
            .upsert(&TrackRecord {
                title: Some("Night Bus".into()),
                artist: Some("Dusk".into()),
                duration_secs: 240.0,
                ..sample_track("/a.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                title: Some("Dawn".into()),
                artist: Some("Zed".into()),
                duration_secs: 90.0,
                format: "flac".into(),
                ..sample_track("/b.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                title: Some("Night Drive".into()),
                artist: Some("Dusk".into()),
                source: Some("ytdlp".into()),
                ..sample_track("/c.wav", Room::Collection)
            })
            .unwrap();

        let night = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    search: Some("night".into()),
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            night.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(),
            ["/a.wav"]
        );

        let by_time = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    sort_by: Some(TrackSort::Duration),
                    sort_dir: SortDir::Asc,
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            by_time.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(),
            ["/b.wav", "/a.wav"]
        );

        let by_format = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    sort_by: Some(TrackSort::Format),
                    sort_dir: SortDir::Desc,
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(by_format[0].format, "wav");
        assert_eq!(by_format[1].format, "flac");

        let sourced = cache
            .for_view(
                Room::Collection,
                TrackQuery {
                    search: Some("ytdlp".into()),
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(sourced.len(), 1);
        assert_eq!(cache.count_for_view(Room::Inbox).unwrap(), 2);
        assert_eq!(cache.count_for_view(Room::Collection).unwrap(), 1);
    }

    #[test]
    fn like_metacharacters_are_literals() {
        let cache = IndexCache::memory().unwrap();
        cache
            .upsert(&TrackRecord {
                title: Some("100%".into()),
                ..sample_track("/100%.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                title: Some("1000".into()),
                ..sample_track("/other.wav", Room::Inbox)
            })
            .unwrap();
        let found = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    search: Some("100%".into()),
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            found.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(),
            ["/100%.wav"]
        );
    }

    #[test]
    fn list_queries_skip_fingerprint_json() {
        let cache = IndexCache::memory().unwrap();
        cache
            .upsert(&TrackRecord {
                fingerprint: vec![1, 2, 3],
                fields: BTreeMap::from([("bpm".into(), "120".into())]),
                pcm_sha256: Some("abc".into()),
                ..sample_track("/a.wav", Room::Inbox)
            })
            .unwrap();
        let listed = cache.for_view(Room::Inbox, TrackQuery::default()).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].fingerprint.is_empty());
        assert!(listed[0].fields.is_empty());
        assert_eq!(listed[0].pcm_sha256, None);

        let all_list = cache.all_list().unwrap();
        assert!(all_list[0].fingerprint.is_empty());

        let full = cache.by_path("/a.wav").unwrap().unwrap();
        assert_eq!(full.pcm_sha256.as_deref(), Some("abc"));
        assert_eq!(full.fingerprint, vec![1, 2, 3]);
        assert_eq!(full.fields.get("bpm").map(String::as_str), Some("120"));
    }

    #[test]
    fn sorts_by_bpm_and_camelot_key() {
        let cache = IndexCache::memory().unwrap();
        cache
            .upsert(&TrackRecord {
                bpm: Some(90.0),
                musical_key: Some("10A".into()),
                ..sample_track("/slow.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                bpm: Some(128.0),
                musical_key: Some("8A".into()),
                ..sample_track("/mid.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                bpm: Some(174.0),
                musical_key: Some("8B".into()),
                ..sample_track("/fast.wav", Room::Inbox)
            })
            .unwrap();
        cache
            .upsert(&TrackRecord {
                bpm: None,
                musical_key: None,
                ..sample_track("/none.wav", Room::Inbox)
            })
            .unwrap();

        let by_bpm = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    sort_by: Some(TrackSort::Bpm),
                    sort_dir: SortDir::Asc,
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            by_bpm.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(),
            ["/slow.wav", "/mid.wav", "/fast.wav", "/none.wav"]
        );
        let by_key = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    sort_by: Some(TrackSort::Key),
                    sort_dir: SortDir::Asc,
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            by_key.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(),
            ["/mid.wav", "/fast.wav", "/slow.wav", "/none.wav"]
        );
        let by_key_desc = cache
            .for_view(
                Room::Inbox,
                TrackQuery {
                    sort_by: Some(TrackSort::Key),
                    sort_dir: SortDir::Desc,
                    ..TrackQuery::default()
                },
            )
            .unwrap();
        assert_eq!(
            by_key_desc
                .iter()
                .map(|t| t.path.as_str())
                .collect::<Vec<_>>(),
            ["/slow.wav", "/fast.wav", "/mid.wav", "/none.wav"]
        );
    }

    #[test]
    fn playable_paths_is_a_set() {
        let cache = IndexCache::memory().unwrap();
        cache.upsert(&sample_track("/ok.wav", Room::Inbox)).unwrap();
        cache
            .upsert(&TrackRecord {
                playable: false,
                ..sample_track("/bad.wav", Room::Inbox)
            })
            .unwrap();
        let mut playable: Vec<_> = cache.playable_paths().unwrap().into_iter().collect();
        playable.sort();
        assert_eq!(playable, vec!["/ok.wav".to_string()]);
        let mut paths: Vec<_> = cache.paths().unwrap().into_iter().collect();
        paths.sort();
        assert_eq!(paths, vec!["/bad.wav".to_string(), "/ok.wav".to_string()]);
    }

    #[test]
    fn fresh_cache_is_current_schema() {
        let cache = IndexCache::memory().unwrap();
        assert_eq!(cache.schema_version, SCHEMA_VERSION);
        assert_eq!(SCHEMA_VERSION, 2);
    }

    #[test]
    fn upgrades_unversioned_v1_without_dropping_rows() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("../tests/fixtures/v1-unversioned.sql"))
            .unwrap();
        assert!(!column_names(&db, "tracks").unwrap().contains(&"bpm".into()));
        assert_eq!(read_schema_version(&db).unwrap(), 1);

        let version = migrate_cache(&db).unwrap();
        assert_eq!(version, SCHEMA_VERSION);
        assert_eq!(read_schema_version(&db).unwrap(), SCHEMA_VERSION);
        migrate_cache(&db).unwrap();
        assert_eq!(read_schema_version(&db).unwrap(), SCHEMA_VERSION);

        let names = column_names(&db, "tracks").unwrap();
        assert!(names.contains(&"bpm".into()));
        assert!(names.contains(&"musical_key".into()));
        assert!(names.contains(&"bpm_user_edited".into()));
        assert!(names.contains(&"key_user_edited".into()));

        let cache = IndexCache::new(db).unwrap();
        let row = cache.by_path("/vault/inbox/night.wav").unwrap().unwrap();
        assert_eq!(row.title.as_deref(), Some("Night Bus"));
        assert_eq!(row.artist.as_deref(), Some("Dusk"));
        assert_eq!(row.bpm, None);
        assert_eq!(row.musical_key, None);
        assert!(!row.bpm_user_edited);
        assert_eq!(cache.schema_version, SCHEMA_VERSION);
    }
}
