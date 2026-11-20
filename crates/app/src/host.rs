//! Reveal-in-Finder and folder picking. Port of gpuix host-actions
//! and folder-picker.

use std::path::Path;
use std::process::{Command, Stdio};

pub fn folder_pick_hint() -> &'static str {
    "Folder picker was cancelled or isn’t available. Type the path, then Save paths."
}

pub fn normalize_picked_folder(path: Option<&str>) -> Option<String> {
    let path = path?.trim();
    if path.is_empty() {
        return None;
    }
    Some(path.trim_end_matches('/').to_string())
}

pub fn reveal_path(path: &str) -> bool {
    if cfg!(target_os = "macos") {
        return run(&["open", "-R", path]);
    }
    let parent = Path::new(path)
        .parent()
        .map(|parent| parent.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| ".".into());
    run(&["xdg-open", &parent])
}

pub fn cover_mime(path: &str) -> &'static str {
    match Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    }
}

#[allow(dead_code)]
pub fn is_cover_file(path: &str) -> bool {
    matches!(
        Path::new(path)
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .as_deref(),
        Some("jpg" | "jpeg" | "png" | "gif" | "webp")
    )
}

pub fn pick_cover_file(prompt: &str) -> Option<String> {
    if cfg!(target_os = "macos") {
        let script = format!(
            "try\n  POSIX path of (choose file with prompt {} of type {{\"public.jpeg\", \"public.png\", \"public.gif\", \"public.webp\", \"JPEG\", \"PNG\", \"GIF\"}} without invisibles)\non error\n  return \"\"\nend try",
            json_string(prompt)
        );
        let output = Command::new("osascript")
            .args(["-e", &script])
            .output()
            .ok()?;
        return normalize_picked_folder(Some(String::from_utf8_lossy(&output.stdout).trim()));
    }
    let zenity_title = format!("--title={prompt}");
    if let Some(path) = run_stdout(&[
        "zenity",
        "--file-selection",
        zenity_title.as_str(),
        "--file-filter=Images | *.jpg *.jpeg *.png *.gif *.webp",
    ]) {
        return normalize_picked_folder(Some(&path));
    }
    run_stdout(&[
        "kdialog",
        "--getopenfilename",
        ".",
        "*.jpg *.jpeg *.png *.gif *.webp",
        "--title",
        prompt,
    ])
    .and_then(|path| normalize_picked_folder(Some(&path)))
}

pub fn pick_folder(prompt: &str) -> Option<String> {
    if cfg!(target_os = "macos") {
        let script = format!(
            "try\n  POSIX path of (choose folder with prompt {})\non error\n  return \"\"\nend try",
            json_string(prompt)
        );
        let output = Command::new("osascript")
            .args(["-e", &script])
            .output()
            .ok()?;
        return normalize_picked_folder(Some(String::from_utf8_lossy(&output.stdout).trim()));
    }
    let zenity_title = format!("--title={prompt}");
    if let Some(path) = run_stdout(&[
        "zenity",
        "--file-selection",
        "--directory",
        zenity_title.as_str(),
    ]) {
        if let Some(normalized) = normalize_picked_folder(Some(&path)) {
            return Some(normalized);
        }
    }
    if let Some(path) = run_stdout(&["kdialog", "--getexistingdirectory", ".", "--title", prompt]) {
        if let Some(normalized) = normalize_picked_folder(Some(&path)) {
            return Some(normalized);
        }
    }
    None
}

fn json_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"Choose a folder\"".into())
}

fn run(args: &[&str]) -> bool {
    let Some((cmd, rest)) = args.split_first() else {
        return false;
    };
    Command::new(cmd)
        .args(rest)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

fn run_stdout(args: &[&str]) -> Option<String> {
    let (cmd, rest) = args.split_first()?;
    let output = Command::new(cmd)
        .args(rest)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_strips_trailing_slash() {
        assert_eq!(
            normalize_picked_folder(Some("/music/muse/")),
            Some("/music/muse".into())
        );
        assert_eq!(normalize_picked_folder(Some("  ")), None);
        assert_eq!(normalize_picked_folder(None), None);
    }

    #[test]
    fn cover_mime_matches_gpuix() {
        assert_eq!(cover_mime("/art.png"), "image/png");
        assert_eq!(cover_mime("/art.jpg"), "image/jpeg");
        assert!(is_cover_file("/art.webp"));
        assert!(!is_cover_file("/track.wav"));
    }
}
