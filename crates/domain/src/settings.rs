use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use crate::error::{assert_supported_platform, DomainError};
use crate::types::{AppSettings, PlayQueue};

#[derive(Debug, Clone, PartialEq)]
pub struct SettingsLoad {
    pub settings: AppSettings,
    pub warning: Option<String>,
}

pub fn empty_settings() -> AppSettings {
    AppSettings::default()
}

pub fn default_settings_path() -> PathBuf {
    if let Ok(path) = std::env::var("MUSE_SETTINGS_PATH") {
        let path = path.trim();
        if !path.is_empty() {
            return PathBuf::from(path);
        }
    }
    if cfg!(target_os = "macos") {
        return home_dir()
            .join("Library")
            .join("Application Support")
            .join("Muse")
            .join("settings.json");
    }
    let base = std::env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home_dir().join(".config"));
    base.join("muse").join("settings.json")
}

pub fn default_queue_path(settings_path: Option<&Path>) -> PathBuf {
    let settings_path = settings_path
        .map(Path::to_path_buf)
        .unwrap_or_else(default_settings_path);
    settings_path
        .parent()
        .map(|parent| parent.join("queue.json"))
        .unwrap_or_else(|| PathBuf::from("queue.json"))
}

pub fn home_dir() -> PathBuf {
    std::env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn is_object(value: &Value) -> bool {
    value.is_object()
}

fn parse_settings(raw: &str) -> Result<AppSettings, serde_json::Error> {
    let parsed: Value = serde_json::from_str(raw)?;
    if !is_object(&parsed) {
        return Err(serde_json::Error::io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "settings is not an object",
        )));
    }
    let mut merged = serde_json::to_value(empty_settings())?;
    if let (Some(base), Some(incoming)) = (merged.as_object_mut(), parsed.as_object()) {
        for (key, value) in incoming {
            base.insert(key.clone(), value.clone());
        }
    }
    serde_json::from_value(merged)
}

fn persistable_settings(settings: &AppSettings) -> AppSettings {
    let mut persistable = settings.clone();
    persistable.queue = None;
    persistable
}

pub fn write_json_atomic(
    path: impl AsRef<Path>,
    value: &impl Serialize,
) -> Result<(), DomainError> {
    assert_supported_platform()?;
    let path = path.as_ref();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    let bak = PathBuf::from(format!("{}.bak", path.display()));
    let payload = format!("{}\n", serde_json::to_string_pretty(value)?);
    fs::write(&tmp, payload)?;
    if path.exists() {
        let valid = fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .is_some();
        if valid {
            fs::copy(path, &bak)?;
        } else {
            let dest = if bak.exists() {
                PathBuf::from(format!("{}.corrupt", path.display()))
            } else {
                bak
            };
            fs::rename(path, dest)?;
        }
    }
    fs::rename(tmp, path)?;
    Ok(())
}

pub fn read_app_settings(path: impl AsRef<Path>) -> Result<SettingsLoad, DomainError> {
    let path = path.as_ref();
    match fs::read_to_string(path) {
        Ok(raw) => match parse_settings(&raw) {
            Ok(settings) => Ok(SettingsLoad {
                settings,
                warning: None,
            }),
            Err(cause) => {
                let bak = PathBuf::from(format!("{}.bak", path.display()));
                match fs::read_to_string(&bak)
                    .ok()
                    .and_then(|raw| parse_settings(&raw).ok())
                {
                    Some(settings) => Ok(SettingsLoad {
                        settings,
                        warning: Some(format!(
                            "Settings file was corrupt; restored from backup: {}",
                            path.display()
                        )),
                    }),
                    None => Err(DomainError::SettingsCorrupt {
                        path: path.to_path_buf(),
                        source: Some(Box::new(cause)),
                    }),
                }
            }
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(SettingsLoad {
            settings: empty_settings(),
            warning: None,
        }),
        Err(error) => Err(error.into()),
    }
}

pub fn load_app_settings(path: impl AsRef<Path>) -> Result<AppSettings, DomainError> {
    Ok(read_app_settings(path)?.settings)
}

pub fn save_app_settings(
    settings: &AppSettings,
    path: impl AsRef<Path>,
) -> Result<(), DomainError> {
    write_json_atomic(path, &persistable_settings(settings))
}

pub fn load_play_queue(path: impl AsRef<Path>) -> Option<PlayQueue> {
    let raw = fs::read_to_string(path).ok()?;
    let parsed: Value = serde_json::from_str(&raw).ok()?;
    if !is_object(&parsed) {
        return None;
    }
    serde_json::from_value(parsed).ok()
}

pub fn save_play_queue(queue: &PlayQueue, path: impl AsRef<Path>) -> Result<(), DomainError> {
    write_json_atomic(path, queue)
}

/// Rust writes immediately; the TS debounce is a UI concern.
pub fn flush_app_settings() {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::musical_key::KeyNotation;
    use serde_json::json;
    use tempfile::tempdir;

    #[test]
    fn save_then_load_round_trips_paths_volume_and_mute() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let next = AppSettings {
            vault_path: Some("/music/muse".into()),
            dj_library_path: Some("/music/dj".into()),
            filename_pattern: Some("{artist} - {title}".into()),
            volume: Some(0.4),
            muted: Some(true),
            playback_speed: Some(1.25),
            key_notation: Some(KeyNotation::Musical),
            ..AppSettings {
                filename_pattern: None,
                ..AppSettings::default()
            }
        };
        // Don't force the empty-settings filename default onto this write.
        let mut written = next.clone();
        written.filename_pattern = Some("{artist} - {title}".into());
        save_app_settings(&written, &path).unwrap();
        flush_app_settings();
        let loaded = load_app_settings(&path).unwrap();
        assert_eq!(loaded.vault_path.as_deref(), Some("/music/muse"));
        assert_eq!(loaded.dj_library_path.as_deref(), Some("/music/dj"));
        assert_eq!(
            loaded.filename_pattern.as_deref(),
            Some("{artist} - {title}")
        );
        assert_eq!(loaded.volume, Some(0.4));
        assert_eq!(loaded.muted, Some(true));
        assert_eq!(loaded.playback_speed, Some(1.25));
        assert_eq!(loaded.key_notation, Some(KeyNotation::Musical));
    }

    #[test]
    fn writes_are_atomic_and_keep_a_bak() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        write_json_atomic(&path, &json!({ "vaultPath": "/one" })).unwrap();
        assert!(!PathBuf::from(format!("{}.tmp", path.display())).exists());
        assert_eq!(
            serde_json::from_str::<Value>(&fs::read_to_string(&path).unwrap()).unwrap(),
            json!({ "vaultPath": "/one" })
        );
        write_json_atomic(&path, &json!({ "vaultPath": "/two" })).unwrap();
        assert!(!PathBuf::from(format!("{}.tmp", path.display())).exists());
        assert_eq!(
            serde_json::from_str::<Value>(&fs::read_to_string(&path).unwrap()).unwrap(),
            json!({ "vaultPath": "/two" })
        );
        assert_eq!(
            serde_json::from_str::<Value>(
                &fs::read_to_string(format!("{}.bak", path.display())).unwrap()
            )
            .unwrap(),
            json!({ "vaultPath": "/one" })
        );
    }

    #[test]
    fn corrupt_settings_are_not_empty_defaults() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, "{not json").unwrap();
        let error = load_app_settings(&path).unwrap_err();
        assert!(matches!(error, DomainError::SettingsCorrupt { .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "{not json");
    }

    #[test]
    fn corrupt_settings_restore_from_bak() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, "{broken").unwrap();
        fs::write(
            format!("{}.bak", path.display()),
            format!(
                "{}\n",
                serde_json::to_string_pretty(&json!({ "vaultPath": "/from-bak", "volume": 0.8 }))
                    .unwrap()
            ),
        )
        .unwrap();
        let loaded = read_app_settings(&path).unwrap();
        assert_eq!(loaded.settings.vault_path.as_deref(), Some("/from-bak"));
        assert_eq!(loaded.settings.volume, Some(0.8));
        assert!(loaded.warning.as_deref().unwrap().contains("corrupt"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "{broken");
    }

    #[test]
    fn saving_over_corrupt_keeps_garbage_in_bak() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, "{broken").unwrap();
        write_json_atomic(&path, &json!({ "vaultPath": "/recovered" })).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&fs::read_to_string(&path).unwrap()).unwrap(),
            json!({ "vaultPath": "/recovered" })
        );
        assert_eq!(
            fs::read_to_string(format!("{}.bak", path.display())).unwrap(),
            "{broken"
        );
    }

    #[test]
    fn play_queue_lives_in_its_own_file() {
        let dir = tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let queue_path = dir.path().join("queue.json");
        save_app_settings(
            &AppSettings {
                vault_path: Some("/vault".into()),
                filename_pattern: None,
                queue: Some(PlayQueue {
                    current: Some("/should-not-persist".into()),
                    next: Some(vec!["/a".into()]),
                    ..PlayQueue {
                        extra: serde_json::Map::new(),
                        current: Some("/should-not-persist".into()),
                        next: Some(vec!["/a".into()]),
                        ahead: None,
                        queued: None,
                        context: None,
                        history: None,
                        shuffle: None,
                        repeat: None,
                        seed: None,
                    }
                }),
                ..empty_settings()
            },
            &settings_path,
        )
        .unwrap();
        save_play_queue(
            &PlayQueue {
                current: Some("/now".into()),
                next: Some(vec!["/b".into(), "/c".into()]),
                shuffle: Some(true),
                ahead: None,
                queued: None,
                context: None,
                history: None,
                repeat: None,
                seed: None,
                extra: serde_json::Map::new(),
            },
            &queue_path,
        )
        .unwrap();
        let raw: Value =
            serde_json::from_str(&fs::read_to_string(&settings_path).unwrap()).unwrap();
        assert_eq!(raw.get("vaultPath").and_then(Value::as_str), Some("/vault"));
        assert!(raw.get("queue").is_none());
        let queue = load_play_queue(&queue_path).unwrap();
        assert_eq!(queue.current.as_deref(), Some("/now"));
        assert_eq!(
            queue.next.as_deref(),
            Some(&["/b".to_string(), "/c".to_string()][..])
        );
        assert_eq!(queue.shuffle, Some(true));
    }

    #[test]
    fn missing_or_corrupt_queue_json_is_none() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("queue.json");
        assert!(load_play_queue(&missing).is_none());
        fs::write(&missing, "{not json").unwrap();
        assert!(load_play_queue(&missing).is_none());
        fs::write(&missing, "[1,2]").unwrap();
        assert!(load_play_queue(&missing).is_none());
        fs::write(&missing, "\"a string\"").unwrap();
        assert!(load_play_queue(&missing).is_none());
    }
}
