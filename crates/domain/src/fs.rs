use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::audio::is_audio_file;
use crate::error::DomainError;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FileInfo {
    pub mtime_ms: f64,
    pub size: i64,
    pub is_directory: bool,
}

pub fn exists(path: impl AsRef<Path>) -> bool {
    path.as_ref().exists()
}

pub fn mkdirp(path: impl AsRef<Path>) -> Result<(), DomainError> {
    fs::create_dir_all(path.as_ref()).map_err(|cause| DomainError::FileIo {
        op: "mkdir",
        path: path.as_ref().display().to_string(),
        cause: cause.to_string(),
    })
}

pub fn read_dir_names(path: impl AsRef<Path>) -> Result<Vec<String>, DomainError> {
    let path = path.as_ref();
    let entries = fs::read_dir(path).map_err(|cause| DomainError::FileIo {
        op: "readdir",
        path: path.display().to_string(),
        cause: cause.to_string(),
    })?;
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|cause| DomainError::FileIo {
            op: "readdir",
            path: path.display().to_string(),
            cause: cause.to_string(),
        })?;
        if let Some(name) = entry.file_name().to_str() {
            names.push(name.to_string());
        }
    }
    Ok(names)
}

pub fn stat(path: impl AsRef<Path>) -> Result<FileInfo, DomainError> {
    let path = path.as_ref();
    let info = fs::metadata(path).map_err(|cause| DomainError::FileIo {
        op: "stat",
        path: path.display().to_string(),
        cause: cause.to_string(),
    })?;
    Ok(FileInfo {
        mtime_ms: mtime_ms(&info),
        size: info.len() as i64,
        is_directory: info.is_dir(),
    })
}

pub fn read_text(path: impl AsRef<Path>) -> Result<String, DomainError> {
    let path = path.as_ref();
    fs::read_to_string(path).map_err(|cause| DomainError::FileIo {
        op: "read",
        path: path.display().to_string(),
        cause: cause.to_string(),
    })
}

pub fn write_text(path: impl AsRef<Path>, text: impl AsRef<str>) -> Result<(), DomainError> {
    let path = path.as_ref();
    if let Some(parent) = path.parent() {
        mkdirp(parent)?;
    }
    fs::write(path, text.as_ref()).map_err(|cause| DomainError::FileIo {
        op: "write",
        path: path.display().to_string(),
        cause: cause.to_string(),
    })
}

pub fn walk_audio(roots: &[impl AsRef<Path>]) -> Result<Vec<PathBuf>, DomainError> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for root in roots {
        walk_dir(root.as_ref(), &mut out, &mut seen);
    }
    out.sort();
    Ok(out)
}

fn walk_dir(dir: &Path, out: &mut Vec<PathBuf>, seen: &mut std::collections::HashSet<PathBuf>) {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name == ".muse" || name == "node_modules" || name == "duplicates" {
            continue;
        }
        let full = entry.path();
        let info = match fs::metadata(&full) {
            Ok(info) => info,
            Err(_) => continue,
        };
        if info.is_dir() {
            walk_dir(&full, out, seen);
            continue;
        }
        if is_audio_file(&full) && seen.insert(full.clone()) {
            out.push(full);
        }
    }
}

pub fn mtime_ms(info: &fs::Metadata) -> f64 {
    info.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}
