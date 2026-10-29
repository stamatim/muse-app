//! Vault path resolution. CLI and env win; settings.json is the last fallback.

use std::env;
use std::path::{Path, PathBuf};

use muse_domain::{read_app_settings, resolve_path};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
            path: resolve_path(path),
            source: VaultSource::Cli,
        });
    }
    if let Ok(path) = env::var("MUSE_VAULT") {
        let path = path.trim();
        if !path.is_empty() {
            return Some(ResolvedVault {
                path: resolve_path(path),
                source: VaultSource::Env,
            });
        }
    }
    vault_from_settings(&default_settings_path()).map(|path| ResolvedVault {
        path,
        source: VaultSource::Settings,
    })
}

impl VaultSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Cli => "cli",
            Self::Env => "env",
            Self::Settings => "settings",
        }
    }
}

pub fn cache_path(vault: &Path) -> PathBuf {
    vault.join(".muse").join("cache.sqlite")
}

/// Same locations as `packages/domain` / `muse_domain::default_settings_path`.
pub fn default_settings_path() -> PathBuf {
    muse_domain::default_settings_path()
}

pub fn settings_vault_path_raw(path: &Path) -> Option<String> {
    let loaded = read_app_settings(path).ok()?;
    loaded
        .settings
        .vault_path
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

pub fn vault_from_settings(path: &Path) -> Option<PathBuf> {
    settings_vault_path_raw(path).map(resolve_path)
}

pub fn parse_cli_vault(args: impl IntoIterator<Item = String>) -> Result<Option<PathBuf>, String> {
    let mut args = args.into_iter().skip(1);
    let mut vault = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--help" | "-h" => return Err("help".into()),
            "--vault" | "-v" => {
                let value = args
                    .next()
                    .ok_or_else(|| "--vault needs a path".to_string())?;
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
    use std::fs;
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
    fn resolve_vault_expands_tilde_relative_and_trailing_slash() {
        let home = resolve_path("~");
        let tilde = resolve_vault(Some(PathBuf::from("~/Music/Vault/"))).unwrap();
        assert_eq!(tilde.path, home.join("Music").join("Vault"));
        assert_eq!(tilde.source, VaultSource::Cli);

        let cwd = env::current_dir().unwrap();
        let relative = resolve_vault(Some(PathBuf::from("./inbox/"))).unwrap();
        assert_eq!(relative.path, cwd.join("inbox"));
    }

    #[test]
    fn reads_tilde_and_trailing_slash_from_settings_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut file = fs::File::create(&path).unwrap();
        writeln!(file, r#"{{"vaultPath":"~/Music/Vault/"}}"#).unwrap();
        assert_eq!(
            vault_from_settings(&path).as_deref(),
            Some(resolve_path("~/Music/Vault").as_path())
        );
        assert_eq!(
            settings_vault_path_raw(&path).as_deref(),
            Some("~/Music/Vault/")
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
