use std::path::{Path, PathBuf};
use std::process::Command;

use crate::error::DomainError;
use crate::job::{check_abort, JobToken};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DownloadResult {
    pub path: PathBuf,
    pub receipt: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoverAttachResult {
    pub embedded: bool,
    pub sidecar: Option<PathBuf>,
    pub note: String,
}

pub const THUMBNAIL_EXTS: &[&str] = &[".jpg", ".jpeg", ".png", ".webp"];

pub const COVER_NOTE_NONE: &str = "No cover art from this URL";
pub const COVER_NOTE_EMBEDDED: &str = "Cover art embedded";
pub const COVER_NOTE_SIDECAR: &str = "Cover saved beside the file";
pub const COVER_NOTE_WEBP_NEEDS_FFMPEG: &str =
    "Cover saved as WebP beside the file · install ffmpeg to embed it";
pub const COVER_NOTE_CONVERT_FAILED: &str =
    "Cover saved as WebP beside the file · ffmpeg could not convert it";
pub const COVER_NOTE_EMBED_FAILED: &str = "Cover saved beside the file · could not embed it";

fn embeddable_cover_mime(mime: &str) -> bool {
    matches!(mime, "image/jpeg" | "image/png" | "image/gif")
}

pub fn bundled_resource(kind: &str, name: &str, exec_path: &Path) -> PathBuf {
    exec_path
        .parent()
        .unwrap_or(exec_path)
        .join("..")
        .join("Resources")
        .join(kind)
        .join(name)
}

fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).find_map(|dir| {
        let candidate = dir.join(name);
        candidate.is_file().then_some(candidate)
    })
}

pub fn find_yt_dlp() -> Option<PathBuf> {
    if let Some(override_path) = std::env::var_os("MUSE_YT_DLP") {
        let path = PathBuf::from(override_path);
        if path.exists() {
            return Some(path);
        }
    }
    if let Ok(exec) = std::env::current_exe() {
        let bundled = bundled_resource("bin", "yt-dlp", &exec);
        if bundled.exists() {
            return Some(bundled);
        }
    }
    find_on_path("yt-dlp")
}

pub fn find_ffmpeg() -> Option<PathBuf> {
    if let Some(override_path) = std::env::var_os("MUSE_FFMPEG") {
        let path = PathBuf::from(override_path);
        if path.exists() {
            return Some(path);
        }
    }
    if let Ok(exec) = std::env::current_exe() {
        let bundled = bundled_resource("bin", "ffmpeg", &exec);
        if bundled.exists() {
            return Some(bundled);
        }
    }
    find_on_path("ffmpeg")
}

pub fn mime_for_cover_file(path: &Path) -> Option<&'static str> {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg") | Some("jpeg") => Some("image/jpeg"),
        Some("png") => Some("image/png"),
        Some("gif") => Some("image/gif"),
        Some("webp") => Some("image/webp"),
        _ => None,
    }
}

pub fn audio_stem(audio_path: &Path) -> PathBuf {
    let mut stem = audio_path.to_path_buf();
    stem.set_extension("");
    stem
}

pub fn thumbnail_candidates(audio_path: &Path) -> Vec<PathBuf> {
    let stem = audio_stem(audio_path);
    THUMBNAIL_EXTS
        .iter()
        .map(|ext| {
            let mut path = stem.clone();
            // stem has no extension; append via file name.
            let name = format!(
                "{}{ext}",
                stem.file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("track")
            );
            path.set_file_name(name);
            path
        })
        .collect()
}

pub fn find_downloaded_thumbnail(audio_path: &Path) -> Option<PathBuf> {
    thumbnail_candidates(audio_path)
        .into_iter()
        .find(|path| path.exists())
}

pub fn relocate_sidecar(from_audio: &Path, to_audio: &Path) -> Option<PathBuf> {
    if from_audio == to_audio {
        return find_downloaded_thumbnail(to_audio);
    }
    let from = find_downloaded_thumbnail(from_audio)?;
    let ext = from.extension().and_then(|ext| ext.to_str()).unwrap_or("");
    let dest = {
        let mut dest = audio_stem(to_audio);
        dest.set_extension(ext);
        dest
    };
    if from != dest && from.exists() && !dest.exists() {
        let _ = std::fs::rename(&from, &dest);
    }
    if dest.exists() {
        Some(dest)
    } else {
        Some(from)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoverPlan {
    None {
        note: &'static str,
    },
    SidecarOnly {
        sidecar: PathBuf,
        note: &'static str,
    },
    Embed {
        sidecar: PathBuf,
        mime: String,
        needs_convert: bool,
        note: &'static str,
    },
}

pub fn plan_cover_attach(
    audio_path: &Path,
    ffmpeg: Option<&Path>,
    thumbnail: Option<PathBuf>,
) -> CoverPlan {
    let Some(thumb) = thumbnail.or_else(|| find_downloaded_thumbnail(audio_path)) else {
        return CoverPlan::None {
            note: COVER_NOTE_NONE,
        };
    };
    let mime = mime_for_cover_file(&thumb);
    if let Some(mime) = mime.filter(|mime| embeddable_cover_mime(mime)) {
        return CoverPlan::Embed {
            sidecar: thumb,
            mime: mime.to_string(),
            needs_convert: false,
            note: COVER_NOTE_EMBEDDED,
        };
    }
    if mime == Some("image/webp") && ffmpeg.is_some() {
        return CoverPlan::Embed {
            sidecar: thumb,
            mime: "image/jpeg".into(),
            needs_convert: true,
            note: COVER_NOTE_EMBEDDED,
        };
    }
    if mime == Some("image/webp") {
        return CoverPlan::SidecarOnly {
            sidecar: thumb,
            note: COVER_NOTE_WEBP_NEEDS_FFMPEG,
        };
    }
    CoverPlan::SidecarOnly {
        sidecar: thumb,
        note: COVER_NOTE_SIDECAR,
    }
}

pub fn build_yt_dlp_args(url: &str, output: &str) -> Vec<String> {
    [
        "--no-playlist",
        "--no-overwrites",
        "-o",
        output,
        "--write-thumbnail",
        "--print",
        "after_move:%(filepath)s",
        "--print",
        "after_move:%(extractor)s:%(id)s",
        url,
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

pub fn convert_image_to_jpeg(ffmpeg: &Path, input: &Path, output: &Path) -> bool {
    Command::new(ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            &input.to_string_lossy(),
            &output.to_string_lossy(),
        ])
        .status()
        .map(|status| status.success() && output.exists())
        .unwrap_or(false)
}

pub fn attach_downloaded_cover(
    audio_path: &Path,
    ffmpeg: Option<&Path>,
    write_cover: Option<&dyn Fn(&Path, &str, &[u8]) -> Result<(), DomainError>>,
) -> CoverAttachResult {
    let plan = plan_cover_attach(audio_path, ffmpeg, None);
    match plan {
        CoverPlan::None { note } => CoverAttachResult {
            embedded: false,
            sidecar: None,
            note: note.into(),
        },
        CoverPlan::SidecarOnly { sidecar, note } => CoverAttachResult {
            embedded: false,
            sidecar: Some(sidecar),
            note: note.into(),
        },
        CoverPlan::Embed {
            sidecar,
            mime,
            needs_convert,
            note: _,
        } => {
            let mut file = sidecar.clone();
            let mut mime = mime;
            if needs_convert {
                let Some(ffmpeg) = ffmpeg else {
                    return CoverAttachResult {
                        embedded: false,
                        sidecar: Some(sidecar),
                        note: COVER_NOTE_WEBP_NEEDS_FFMPEG.into(),
                    };
                };
                let dest = audio_stem(audio_path).with_extension("jpg");
                if !convert_image_to_jpeg(ffmpeg, &sidecar, &dest) {
                    return CoverAttachResult {
                        embedded: false,
                        sidecar: Some(sidecar),
                        note: COVER_NOTE_CONVERT_FAILED.into(),
                    };
                }
                file = dest;
                mime = "image/jpeg".into();
            }
            let Some(write_cover) = write_cover else {
                return CoverAttachResult {
                    embedded: false,
                    sidecar: Some(file),
                    note: COVER_NOTE_SIDECAR.into(),
                };
            };
            match std::fs::read(&file) {
                Ok(bytes) => match write_cover(audio_path, &mime, &bytes) {
                    Ok(()) => CoverAttachResult {
                        embedded: true,
                        sidecar: Some(file),
                        note: COVER_NOTE_EMBEDDED.into(),
                    },
                    Err(_) => CoverAttachResult {
                        embedded: false,
                        sidecar: Some(file),
                        note: COVER_NOTE_EMBED_FAILED.into(),
                    },
                },
                Err(_) => CoverAttachResult {
                    embedded: false,
                    sidecar: Some(file),
                    note: COVER_NOTE_EMBED_FAILED.into(),
                },
            }
        }
    }
}

pub fn surviving_ingest_path(
    path: Option<&str>,
    keeper: Option<&str>,
    kept: Option<&str>,
    fallback: &Path,
) -> PathBuf {
    path.or(keeper)
        .or(kept)
        .map(PathBuf::from)
        .unwrap_or_else(|| fallback.to_path_buf())
}

pub fn format_ingest_status(cover_note: Option<&str>) -> String {
    match cover_note.map(str::trim).filter(|note| !note.is_empty()) {
        Some(cover) => format!("Downloaded · {cover}"),
        None => "Downloaded".into(),
    }
}

pub fn download_to_inbox(
    url: &str,
    inbox_path: &Path,
    abort: Option<&JobToken>,
) -> Result<DownloadResult, DomainError> {
    check_abort(abort, "Download")?;
    let Some(binary) = find_yt_dlp() else {
        return Err(DomainError::YtDlpMissing);
    };
    let output = format!("{}/%(title).200B.%(ext)s", inbox_path.display());
    let args = build_yt_dlp_args(url, &output);
    let mut command = Command::new(&binary);
    command.args(&args);
    let output = command
        .output()
        .map_err(|cause| DomainError::IngestFailed {
            url: url.into(),
            cause: cause.to_string(),
        })?;
    check_abort(abort, "Download")?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(DomainError::IngestFailed {
            url: url.into(),
            cause: if stderr.is_empty() {
                format!("yt-dlp exited {}", output.status)
            } else {
                stderr
            },
        });
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let lines: Vec<_> = stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    let path = lines.first().ok_or_else(|| DomainError::IngestFailed {
        url: url.into(),
        cause: "yt-dlp printed no filepath".into(),
    })?;
    let receipt = lines.get(1).copied().unwrap_or("").to_string();
    Ok(DownloadResult {
        path: PathBuf::from(*path),
        receipt,
        url: url.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn yt_dlp_args_ask_for_thumbnail_and_never_embed() {
        let args = build_yt_dlp_args("https://soundcloud.com/x", "/inbox/%(title).200B.%(ext)s");
        assert!(args.contains(&"--write-thumbnail".into()));
        assert!(!args.iter().any(|arg| arg.contains("embed-thumbnail")));
        assert!(!args.iter().any(|arg| arg.contains("convert-thumbnails")));
    }

    #[test]
    fn format_ingest_status_includes_cover_note() {
        assert_eq!(
            format_ingest_status(Some(COVER_NOTE_EMBEDDED)),
            format!("Downloaded · {COVER_NOTE_EMBEDDED}")
        );
        assert_eq!(format_ingest_status(None), "Downloaded");
    }

    #[test]
    fn plan_cover_none_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let audio = dir.path().join("track.wav");
        std::fs::write(&audio, b"x").unwrap();
        assert!(matches!(
            plan_cover_attach(&audio, None, None),
            CoverPlan::None { .. }
        ));
    }
}
