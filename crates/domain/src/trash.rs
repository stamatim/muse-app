//! Move a file into the OS Trash. Bytes stay recoverable; never unlinks the only copy.

use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use crate::error::DomainError;
use crate::fs as muse_fs;
use crate::relocate::relocate_file;
use crate::rooms::resolve_path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrashKind {
    Freedesktop,
    Macos,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashLocation {
    pub files_dir: PathBuf,
    pub info_dir: Option<PathBuf>,
    pub kind: TrashKind,
}

#[derive(Clone)]
pub struct TrashChoice {
    pub platform: &'static str,
    pub home: PathBuf,
    pub xdg_data_home: PathBuf,
    pub uid: u32,
    pub same_device: fn(&Path, &Path) -> bool,
    pub mount_point: fn(&Path) -> PathBuf,
}

impl Default for TrashChoice {
    fn default() -> Self {
        Self {
            platform: std::env::consts::OS,
            home: crate::settings::home_dir(),
            xdg_data_home: xdg_data_home(),
            uid: current_uid(),
            same_device: devices_match,
            mount_point: mount_point_of,
        }
    }
}

fn xdg_data_home() -> PathBuf {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::settings::home_dir().join(".local/share"))
}

fn current_uid() -> u32 {
    // SAFETY: getuid has no preconditions and cannot fail.
    unsafe { libc::getuid() }
}

fn pad(value: u32) -> String {
    format!("{value:02}")
}

/// Percent-encode one path segment the way JS `encodeURIComponent` does.
fn encode_uri_component(part: &str) -> String {
    let mut encoded = String::new();
    for byte in part.bytes() {
        match byte {
            b'A'..=b'Z'
            | b'a'..=b'z'
            | b'0'..=b'9'
            | b'-'
            | b'_'
            | b'.'
            | b'!'
            | b'~'
            | b'*'
            | b'\''
            | b'('
            | b')' => encoded.push(byte as char),
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

pub fn encode_trash_path(file_path: &str) -> String {
    file_path
        .split('/')
        .map(encode_uri_component)
        .collect::<Vec<_>>()
        .join("/")
}

pub fn trash_info_body(original_path: &str) -> String {
    trash_info_body_at(original_path, chrono_like::now())
}

fn trash_info_body_at(original_path: &str, date: chrono_like::Stamp) -> String {
    let stamp = format!(
        "{}-{}-{}T{}:{}:{}",
        date.year,
        pad(date.month),
        pad(date.day),
        pad(date.hour),
        pad(date.minute),
        pad(date.second)
    );
    format!(
        "[Trash Info]\nPath={}\nDeletionDate={stamp}\n",
        encode_trash_path(original_path)
    )
}

/// Walk up to a path that exists so device checks work before the trash dir is created.
pub fn existing_anchor(path: &Path) -> PathBuf {
    let mut current = resolve_path(path);
    while !current.exists() {
        match current.parent() {
            Some(parent) if parent != current => current = parent.to_path_buf(),
            _ => break,
        }
    }
    current
}

pub fn devices_match(left: &Path, right: &Path) -> bool {
    let left = fs::metadata(existing_anchor(left)).ok();
    let right = fs::metadata(existing_anchor(right)).ok();
    match (left, right) {
        (Some(a), Some(b)) => a.dev() == b.dev(),
        _ => false,
    }
}

pub fn mount_point_of(file_path: &Path) -> PathBuf {
    let mut current = resolve_path(file_path)
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("/"));
    let Ok(info) = fs::metadata(existing_anchor(&current)) else {
        return current;
    };
    let dev = info.dev();
    loop {
        let Some(parent) = current
            .parent()
            .filter(|parent| *parent != current.as_path())
        else {
            return current;
        };
        match fs::metadata(parent) {
            Ok(meta) if meta.dev() != dev => return current,
            Err(_) => return current,
            Ok(_) => current = parent.to_path_buf(),
        }
    }
}

fn sticky_trash(top: &Path, uid: u32) -> Option<PathBuf> {
    let shared = top.join(".Trash").join(uid.to_string());
    let info = fs::metadata(&shared).ok()?;
    if info.is_dir() && (info.mode() & 0o1000) != 0 {
        Some(shared)
    } else {
        None
    }
}

fn freedesktop(root: PathBuf) -> TrashLocation {
    TrashLocation {
        files_dir: root.join("files"),
        info_dir: Some(root.join("info")),
        kind: TrashKind::Freedesktop,
    }
}

pub fn choose_trash_location(file_path: &Path, choice: &TrashChoice) -> TrashLocation {
    let file_dir = resolve_path(file_path)
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));

    if choice.platform == "darwin" {
        if (choice.same_device)(&file_dir, &choice.home) {
            return TrashLocation {
                files_dir: choice.home.join(".Trash"),
                info_dir: None,
                kind: TrashKind::Macos,
            };
        }
        return TrashLocation {
            files_dir: (choice.mount_point)(file_path)
                .join(".Trashes")
                .join(choice.uid.to_string()),
            info_dir: None,
            kind: TrashKind::Macos,
        };
    }

    if (choice.same_device)(&file_dir, &choice.xdg_data_home) {
        return freedesktop(choice.xdg_data_home.join("Trash"));
    }
    let top = (choice.mount_point)(file_path);
    let shared = sticky_trash(&top, choice.uid);
    freedesktop(shared.unwrap_or_else(|| top.join(format!(".Trash-{}", choice.uid))))
}

fn unique_in_dir(directory: &Path, filename: &str) -> PathBuf {
    let first = directory.join(filename);
    if !first.exists() {
        return first;
    }
    let path = Path::new(filename);
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| format!(".{ext}"))
        .unwrap_or_default();
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or(filename);
    for n in 2..1000 {
        let candidate = directory.join(format!("{stem} {n}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    directory.join(format!(
        "{stem} {}{ext}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ))
}

fn trash_with_finder(file_path: &Path) -> Result<(), DomainError> {
    let script = format!(
        "tell application \"Finder\" to delete POSIX file {}",
        serde_json::to_string(&file_path.to_string_lossy()).unwrap_or_else(|_| "\"\"".into())
    );
    let output = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .map_err(|cause| DomainError::TrashFailed {
            path: file_path.display().to_string(),
            cause: cause.to_string(),
        })?;
    if output.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(DomainError::TrashFailed {
            path: file_path.display().to_string(),
            cause: if err.is_empty() {
                format!("osascript exited {}", output.status)
            } else {
                err
            },
        })
    }
}

mod chrono_like {
    pub struct Stamp {
        pub year: i32,
        pub month: u32,
        pub day: u32,
        pub hour: u32,
        pub minute: u32,
        pub second: u32,
    }

    pub fn now() -> Stamp {
        use std::time::{SystemTime, UNIX_EPOCH};
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        // UTC, matching gpuix `new Date()` then local pad — tests pass an explicit stamp.
        // Production uses local time via libc localtime_r.
        local_of(secs as i64)
    }

    fn local_of(unix: i64) -> Stamp {
        let mut tm = libc::tm {
            tm_sec: 0,
            tm_min: 0,
            tm_hour: 0,
            tm_mday: 0,
            tm_mon: 0,
            tm_year: 0,
            tm_wday: 0,
            tm_yday: 0,
            tm_isdst: 0,
            tm_gmtoff: 0,
            tm_zone: std::ptr::null(),
        };
        // SAFETY: tm is a valid out-pointer; localtime_r writes into it.
        unsafe {
            libc::localtime_r(&unix, &mut tm);
        }
        Stamp {
            year: tm.tm_year + 1900,
            month: (tm.tm_mon + 1) as u32,
            day: tm.tm_mday as u32,
            hour: tm.tm_hour as u32,
            minute: tm.tm_min as u32,
            second: tm.tm_sec as u32,
        }
    }
}

/// Move a file into the OS Trash. The bytes stay recoverable.
pub fn trash_file(file_path: impl AsRef<Path>) -> Result<PathBuf, DomainError> {
    crate::error::assert_supported_platform()?;
    let resolved = resolve_path(file_path.as_ref());
    let info = fs::metadata(&resolved).map_err(|cause| DomainError::TrashFailed {
        path: resolved.display().to_string(),
        cause: cause.to_string(),
    })?;
    if !info.is_file() {
        return Err(DomainError::TrashFailed {
            path: resolved.display().to_string(),
            cause: "Only a file can be moved to the Trash".into(),
        });
    }

    if cfg!(target_os = "macos") {
        if trash_with_finder(&resolved).is_ok() && !resolved.exists() {
            let location = choose_trash_location(&resolved, &TrashChoice::default());
            return Ok(location.files_dir.join(
                resolved
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .as_ref(),
            ));
        }
    }

    let location = choose_trash_location(&resolved, &TrashChoice::default());
    muse_fs::mkdirp(&location.files_dir)?;
    if let Some(info_dir) = &location.info_dir {
        muse_fs::mkdirp(info_dir)?;
    }
    let dest = unique_in_dir(
        &location.files_dir,
        resolved
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("file"),
    );
    relocate_file(&resolved, &dest)?;
    if let Some(info_dir) = &location.info_dir {
        let info_path = info_dir.join(format!(
            "{}.trashinfo",
            dest.file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("file")
        ));
        let body = trash_info_body(&resolved.to_string_lossy());
        let _ = muse_fs::write_text(&info_path, body);
    }
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn always_same(_: &Path, _: &Path) -> bool {
        true
    }
    fn always_diff(_: &Path, _: &Path) -> bool {
        false
    }
    fn root(_: &Path) -> PathBuf {
        PathBuf::from("/")
    }
    fn usb(_: &Path) -> PathBuf {
        PathBuf::from("/Volumes/USB")
    }

    #[test]
    fn picks_the_home_trash_on_the_same_volume_and_a_volume_trash_otherwise() {
        let linux_home = choose_trash_location(
            Path::new("/music/vault/inbox/a.wav"),
            &TrashChoice {
                platform: "linux",
                home: PathBuf::from("/home/dj"),
                xdg_data_home: PathBuf::from("/home/dj/.local/share"),
                uid: 501,
                same_device: always_same,
                mount_point: root,
            },
        );
        assert_eq!(
            linux_home.files_dir,
            PathBuf::from("/home/dj/.local/share/Trash/files")
        );
        assert_eq!(
            linux_home.info_dir.as_deref(),
            Some(Path::new("/home/dj/.local/share/Trash/info"))
        );

        let linux_volume = choose_trash_location(
            Path::new("/Volumes/USB/a.wav"),
            &TrashChoice {
                platform: "linux",
                home: PathBuf::from("/home/dj"),
                xdg_data_home: PathBuf::from("/home/dj/.local/share"),
                uid: 501,
                same_device: always_diff,
                mount_point: usb,
            },
        );
        assert_eq!(
            linux_volume.files_dir,
            PathBuf::from("/Volumes/USB/.Trash-501/files")
        );

        let mac_home = choose_trash_location(
            Path::new("/Users/dj/Music/a.wav"),
            &TrashChoice {
                platform: "darwin",
                home: PathBuf::from("/Users/dj"),
                xdg_data_home: PathBuf::from("/Users/dj/.local/share"),
                uid: 501,
                same_device: always_same,
                mount_point: root,
            },
        );
        assert_eq!(mac_home.files_dir, PathBuf::from("/Users/dj/.Trash"));
        assert!(mac_home.info_dir.is_none());

        let mac_volume = choose_trash_location(
            Path::new("/Volumes/USB/a.wav"),
            &TrashChoice {
                platform: "darwin",
                home: PathBuf::from("/Users/dj"),
                xdg_data_home: PathBuf::from("/Users/dj/.local/share"),
                uid: 501,
                same_device: always_diff,
                mount_point: usb,
            },
        );
        assert_eq!(
            mac_volume.files_dir,
            PathBuf::from("/Volumes/USB/.Trashes/501")
        );
    }

    #[test]
    fn trash_info_records_the_original_path() {
        assert_eq!(
            encode_trash_path("/music/vault/my track.wav"),
            "/music/vault/my%20track.wav"
        );
        let body = trash_info_body_at(
            "/music/vault/my track.wav",
            chrono_like::Stamp {
                year: 2026,
                month: 10,
                day: 2,
                hour: 4,
                minute: 40,
                second: 0,
            },
        );
        assert!(body.contains("Path=/music/vault/my%20track.wav"));
        assert!(body.contains("DeletionDate=2026-10-02T04:40:00"));
    }

    #[test]
    fn moves_the_file_into_the_freedesktop_trash_and_keeps_the_bytes() {
        let data_home = tempfile::tempdir().unwrap();
        let previous = std::env::var_os("XDG_DATA_HOME");
        std::env::set_var("XDG_DATA_HOME", data_home.path());
        let file = data_home.path().join("broken.wav");
        std::fs::write(&file, "not audio").unwrap();
        let trashed = trash_file(&file).unwrap();
        assert!(trashed.starts_with(data_home.path().join("Trash").join("files")));
        assert_eq!(std::fs::read_to_string(&trashed).unwrap(), "not audio");
        let info = std::fs::read_to_string(
            data_home
                .path()
                .join("Trash")
                .join("info")
                .join("broken.wav.trashinfo"),
        )
        .unwrap();
        assert!(info.contains(&encode_trash_path(&file.to_string_lossy())));
        match previous {
            Some(value) => std::env::set_var("XDG_DATA_HOME", value),
            None => std::env::remove_var("XDG_DATA_HOME"),
        }
    }
}
