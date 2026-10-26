//! Vault path resolution. CLI and env win; settings.json is the last fallback.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum VaultSource {
    Cli,
    Env,
    Settings,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResolvedVault {
    pub path: PathBuf,
    pub source: VaultSource,
}

/// Order: `--vault` / positional CLI, `MUSE_VAULT`, then `vaultPath` in settings.
pub fn resolve_vault(cli: Option<PathBuf>) -> Option<ResolvedVault> {
    if let Some(path) = cli.filter(|p| !p.as_os_str().is_empty()) {
        return Some(ResolvedVault {
            path,
            source: VaultSource::Cli,
        });
    }
    if let Ok(path) = env::var("MUSE_VAULT") {
        let path = path.trim();
        if !path.is_empty() {
            return Some(ResolvedVault {
                path: PathBuf::from(path),
                source: VaultSource::Env,
            });
        }
    }
    vault_from_settings(&default_settings_path()).map(|path| ResolvedVault {
        path,
        source: VaultSource::Settings,
    })
}

pub fn cache_path(vault: &Path) -> PathBuf {
    vault.join(".muse").join("cache.sqlite")
}

/// Same locations as `packages/domain/src/settings.ts` `defaultSettingsPath`.
pub fn default_settings_path() -> PathBuf {
    if let Ok(path) = env::var("MUSE_SETTINGS_PATH") {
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
    let base = env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home_dir().join(".config"));
    base.join("muse").join("settings.json")
}

pub fn vault_from_settings(path: &Path) -> Option<PathBuf> {
    let raw = fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    value
        .get("vaultPath")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

fn home_dir() -> PathBuf {
    env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

pub fn parse_cli_vault(args: impl IntoIterator<Item = String>) -> Result<Option<PathBuf>, String> {
    let mut args = args.into_iter().skip(1);
    let mut vault = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--help" | "-h" => return Err("help".into()),
            "--vault" | "-v" => {
                let value = args.next().ok_or_else(|| "--vault needs a path".to_string())?;
                vault = Some(PathBuf::from(value));
            }
            other if other.starts_with('-') => return Err(format!("unknown flag: {other}")),
            other => vault = Some(PathBuf::from(other)),
        }
    }
    Ok(vault)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn reads_vault_path_from_settings_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut file = fs::File::create(&path).unwrap();
        writeln!(file, r#"{{"vaultPath":"/Users/stamati/Music/Vault"}}"#).unwrap();
        assert_eq!(
            vault_from_settings(&path).as_deref(),
            Some(Path::new("/Users/stamati/Music/Vault"))
        );
    }

    #[test]
    fn parse_cli_accepts_flag_and_positional() {
        let flag = parse_cli_vault(["muse-kit".into(), "--vault".into(), "/tmp/v".into()]).unwrap();
        assert_eq!(flag, Some(PathBuf::from("/tmp/v")));
        let pos = parse_cli_vault(["muse-kit".into(), "/tmp/w".into()]).unwrap();
        assert_eq!(pos, Some(PathBuf::from("/tmp/w")));
    }
}
