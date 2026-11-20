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
    #[error("track is not processed: {path}")]
    NotProcessed { path: String },
    #[error("yt-dlp is not installed. Set MUSE_YT_DLP or put yt-dlp on PATH.")]
    YtDlpMissing,
    #[error("download failed for {url}: {cause}")]
    IngestFailed { url: String, cause: String },
    #[error("move failed {from} → {to}: {cause}")]
    FileMoveFailed {
        from: String,
        to: String,
        cause: String,
    },
    #[error("trash failed for {path}: {cause}")]
    TrashFailed { path: String, cause: String },
    #[error("{job} cancelled")]
    JobCancelled { job: String },
    #[error("identity failed for {path}: {cause}")]
    IdentityFailed { path: String, cause: String },
    #[error("destination already exists: {path}")]
    DestinationExists { path: String },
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
