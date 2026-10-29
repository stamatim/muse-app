use std::path::Path;

use crate::types::AUDIO_EXTENSIONS;

pub fn is_audio_file(path: impl AsRef<Path>) -> bool {
    extension_of(path).is_some_and(|ext| AUDIO_EXTENSIONS.contains(&ext.as_str()))
}

pub fn format_from_path(path: impl AsRef<Path>) -> String {
    match extension_of(path).as_deref() {
        Some("mp4" | "m4a" | "aac") => "m4a".into(),
        Some("aif" | "aiff" | "aifc") => "aiff".into(),
        Some("opus" | "ogg") => "ogg".into(),
        Some(other) => other.into(),
        None => "unknown".into(),
    }
}

pub fn extension_of(path: impl AsRef<Path>) -> Option<String> {
    path.as_ref()
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
}
