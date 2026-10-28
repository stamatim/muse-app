use std::path::{Component, Path, PathBuf};

use crate::error::{assert_supported_platform, DomainError};
use crate::types::{AppSettings, ResolvedSettings, Room, DEFAULT_FILENAME_PATTERN};

/// Expand `~` / `~/…`, then resolve like Node `path.resolve` (absolute, `.`/`..`,
/// trailing slash). CLI, `MUSE_VAULT`, and `resolveSettings` all go through this.
pub fn resolve_path(path: impl AsRef<Path>) -> PathBuf {
    let expanded = expand_tilde(path.as_ref());
    let absolute = if expanded.is_absolute() {
        expanded
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(expanded)
    };
    normalize_path(&absolute)
}

fn expand_tilde(path: &Path) -> PathBuf {
    let Some(raw) = path.to_str() else {
        return path.to_path_buf();
    };
    if raw == "~" {
        return crate::settings::home_dir();
    }
    if let Some(rest) = raw.strip_prefix("~/") {
        return crate::settings::home_dir().join(rest);
    }
    path.to_path_buf()
}

pub fn normalize_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

pub fn resolve_settings(settings: &AppSettings) -> Result<ResolvedSettings, DomainError> {
    assert_supported_platform()?;
    let vault = settings
        .vault_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or(DomainError::VaultNotChosen)?;
    let vault_path = resolve_path(vault);
    let inbox_path = settings
        .inbox_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(resolve_path)
        .unwrap_or_else(|| vault_path.join("inbox"));
    let collection_path = settings
        .collection_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(resolve_path)
        .unwrap_or_else(|| vault_path.join("collection"));
    let cold_storage_path = settings
        .cold_storage_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(resolve_path)
        .unwrap_or_else(|| vault_path.join("cold storage"));
    let duplicates_path = vault_path.join("duplicates");
    let dj_library_path = settings
        .dj_library_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(resolve_path);
    let muse_dir = vault_path.join(".muse");
    Ok(ResolvedSettings {
        vault_path,
        inbox_path,
        collection_path,
        cold_storage_path,
        duplicates_path,
        dj_library_path,
        filename_pattern: settings
            .filename_pattern
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or(DEFAULT_FILENAME_PATTERN)
            .to_string(),
        works_dir: muse_dir.join("works"),
        schema_path: muse_dir.join("schema.yaml"),
        cache_path: muse_dir.join("cache.sqlite"),
        muse_dir,
    })
}

pub fn is_inside(file_path: impl AsRef<Path>, root: impl AsRef<Path>) -> bool {
    let file = resolve_path(file_path);
    let root = resolve_path(root);
    file == root || file.starts_with(&root)
}

pub fn room_for_path(settings: &ResolvedSettings, file_path: impl AsRef<Path>) -> Option<Room> {
    let resolved = resolve_path(file_path);
    if is_inside(&resolved, &settings.inbox_path) {
        return Some(Room::Inbox);
    }
    if let Some(dj) = &settings.dj_library_path {
        if is_inside(&resolved, dj) {
            return Some(Room::Dj);
        }
    }
    if is_inside(&resolved, &settings.cold_storage_path) {
        return Some(Room::Cold);
    }
    if is_inside(&resolved, &settings.duplicates_path) {
        return None;
    }
    if is_inside(&resolved, &settings.collection_path) {
        return Some(Room::Collection);
    }
    None
}

pub fn destination_directory(
    settings: &ResolvedSettings,
    room: Room,
) -> Result<PathBuf, DomainError> {
    match room {
        Room::Inbox => Ok(settings.inbox_path.clone()),
        Room::Collection => Ok(settings.collection_path.clone()),
        Room::Cold => Ok(settings.cold_storage_path.clone()),
        Room::Dj => settings
            .dj_library_path
            .clone()
            .ok_or(DomainError::DjLibraryPathMissing),
    }
}

pub fn parent_dir(file_path: impl AsRef<Path>) -> PathBuf {
    normalize_path(file_path.as_ref())
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn settings_with_vault(vault: &str) -> AppSettings {
        AppSettings {
            vault_path: Some(vault.into()),
            ..AppSettings::default()
        }
    }

    #[test]
    fn creates_inbox_collection_and_cold_under_the_vault() {
        let dir = tempdir().unwrap();
        let vault = dir.path();
        let settings = resolve_settings(&settings_with_vault(&vault.to_string_lossy())).unwrap();
        assert_eq!(settings.inbox_path, vault.join("inbox"));
        assert_eq!(settings.collection_path, vault.join("collection"));
        assert_eq!(settings.cold_storage_path, vault.join("cold storage"));
        assert_eq!(settings.duplicates_path, vault.join("duplicates"));
        assert_eq!(settings.muse_dir, vault.join(".muse"));
    }

    #[test]
    fn infers_rooms_including_a_dj_folder_outside_the_vault() {
        let vault = "/music/vault";
        let dj = "/usb/rekordbox";
        let settings = resolve_settings(&AppSettings {
            vault_path: Some(vault.into()),
            dj_library_path: Some(dj.into()),
            ..AppSettings::default()
        })
        .unwrap();
        assert_eq!(
            room_for_path(&settings, Path::new("/music/vault/inbox/a.wav")),
            Some(Room::Inbox)
        );
        assert_eq!(
            room_for_path(&settings, Path::new("/music/vault/collection/a.wav")),
            Some(Room::Collection)
        );
        assert_eq!(
            room_for_path(&settings, Path::new("/music/vault/cold storage/a.wav")),
            Some(Room::Cold)
        );
        assert_eq!(
            room_for_path(&settings, Path::new("/music/vault/duplicates/a.wav")),
            None
        );
        assert_eq!(
            room_for_path(&settings, Path::new("/usb/rekordbox/a.wav")),
            Some(Room::Dj)
        );
        assert!(!is_inside(dj, vault));
        assert_eq!(
            destination_directory(&settings, Room::Dj).unwrap(),
            PathBuf::from(dj)
        );
        assert_eq!(
            destination_directory(&settings, Room::Collection).unwrap(),
            PathBuf::from("/music/vault/collection")
        );
    }

    #[test]
    fn expands_tilde_and_strips_trailing_slashes() {
        let home = crate::settings::home_dir();
        assert_eq!(resolve_path("~"), home);
        assert_eq!(
            resolve_path("~/Documents/Syncthing/Muse/"),
            home.join("Documents").join("Syncthing").join("Muse")
        );
        assert_eq!(
            resolve_path("/Users/smtx/Documents/Muse/"),
            PathBuf::from("/Users/smtx/Documents/Muse")
        );
    }

    #[test]
    fn resolves_relative_paths_against_the_current_directory() {
        let cwd = std::env::current_dir().unwrap();
        assert_eq!(resolve_path("./inbox/"), cwd.join("inbox"));
        assert_eq!(resolve_path("vault/"), cwd.join("vault"));
        assert_eq!(resolve_path("a/../b/./c"), cwd.join("b").join("c"));
    }

    #[test]
    fn accepts_a_dj_folder_inside_the_vault() {
        let settings = resolve_settings(&AppSettings {
            vault_path: Some("/music/vault".into()),
            collection_path: Some("/music/vault/collection".into()),
            dj_library_path: Some("/music/vault/dj".into()),
            ..AppSettings::default()
        })
        .unwrap();
        assert_eq!(
            settings.dj_library_path.as_deref(),
            Some(Path::new("/music/vault/dj"))
        );
        assert_eq!(
            destination_directory(&settings, Room::Dj).unwrap(),
            PathBuf::from("/music/vault/dj")
        );
        assert_eq!(
            room_for_path(&settings, Path::new("/music/vault/dj/a.wav")),
            Some(Room::Dj)
        );
    }
}
