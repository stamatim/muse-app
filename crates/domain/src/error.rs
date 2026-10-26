use std::io;
use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum DomainError {
    #[error("Windows is not supported")]
    WindowsUnsupported,
    #[error("vault path is not set")]
    VaultNotChosen,
    #[error("settings file is corrupt: {path}")]
    SettingsCorrupt {
        path: PathBuf,
        #[source]
        source: Option<Box<dyn std::error::Error + Send + Sync>>,
    },
    #[error("track not found: {path}")]
    TrackNotFound { path: String },
    #[error("DJ library path is not configured")]
    DjLibraryPathMissing,
    #[error("{op} failed for {path}: {cause}")]
    FileIo {
        op: &'static str,
        path: String,
        cause: String,
    },
    #[error("cache: {0}")]
    Cache(#[from] rusqlite::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("yaml: {0}")]
    Yaml(#[from] serde_yaml::Error),
    #[error("io: {0}")]
    Io(#[from] io::Error),
}

pub fn assert_supported_platform() -> Result<(), DomainError> {
    if cfg!(windows) {
        Err(DomainError::WindowsUnsupported)
    } else {
        Ok(())
    }
}
