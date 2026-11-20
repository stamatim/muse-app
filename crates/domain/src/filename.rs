use std::path::{Path, PathBuf};

use crate::types::DEFAULT_FILENAME_PATTERN;

pub const DEFAULT_PATTERN: &str = DEFAULT_FILENAME_PATTERN;

fn is_illegal(ch: char) -> bool {
    matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || ch.is_control()
}

pub fn sanitize_filename(name: &str) -> String {
    let replaced: String = name
        .chars()
        .map(|ch| if is_illegal(ch) { ' ' } else { ch })
        .collect();
    let collapsed = crate::musical_key::collapse(&replaced);
    let trimmed = collapsed.trim_end_matches(['.', ' ']).trim();
    if trimmed.is_empty() {
        "untitled".into()
    } else {
        trimmed.to_string()
    }
}

pub fn format_filename(
    pattern: &str,
    artist: Option<&str>,
    title: Option<&str>,
    ext: &str,
) -> Option<String> {
    let artist = artist.map(str::trim).filter(|value| !value.is_empty())?;
    let title = title.map(str::trim).filter(|value| !value.is_empty())?;
    let rendered = pattern
        .replace("{artist}", artist)
        .replace("{title}", title);
    let safe = sanitize_filename(&rendered);
    let clean_ext = ext.trim_start_matches('.').to_ascii_lowercase();
    Some(format!("{safe}.{clean_ext}"))
}

pub fn next_available_name(
    directory: &Path,
    filename: &str,
    exists: impl Fn(&Path) -> bool,
) -> PathBuf {
    let target = directory.join(filename);
    if !exists(&target) {
        return target;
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
        let candidate = directory.join(format!("{stem} ({n}){ext}"));
        if !exists(&candidate) {
            return candidate;
        }
    }
    directory.join(format!(
        "{stem} ({}){ext}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ))
}

pub fn in_same_directory(from: &Path, to: &Path) -> bool {
    from.parent() == to.parent()
}

/// Pick a free name in `directory`. `current` may keep its own path.
pub fn unique_destination(directory: &Path, filename: &str, current: &Path) -> PathBuf {
    next_available_name(directory, filename, |candidate| {
        candidate != current && candidate.exists()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_the_default_pattern() {
        assert_eq!(
            format_filename("{artist} - {title}", Some("Dusk"), Some("Night Bus"), "wav")
                .as_deref(),
            Some("Dusk - Night Bus.wav")
        );
    }

    #[test]
    fn refuses_to_rename_without_artist_and_title() {
        assert_eq!(
            format_filename("{artist} - {title}", Some("Dusk"), Some(""), "wav"),
            None
        );
        assert_eq!(
            format_filename("{artist} - {title}", Some(""), Some("Night Bus"), "wav"),
            None
        );
    }

    #[test]
    fn strips_characters_that_break_finder() {
        assert_eq!(sanitize_filename("a/b:c*?.wav"), "a b c .wav");
    }

    #[test]
    fn unique_destination_keeps_the_current_path_and_avoids_collisions() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("Dusk - Night Bus.wav");
        std::fs::write(&current, b"a").unwrap();
        assert_eq!(
            unique_destination(dir.path(), "Dusk - Night Bus.wav", &current),
            current
        );
        let other = dir.path().join("taken.wav");
        std::fs::write(&other, b"b").unwrap();
        let dest = unique_destination(dir.path(), "taken.wav", &current);
        assert_eq!(dest, dir.path().join("taken (2).wav"));
        assert!(!dest.exists());
    }
}
