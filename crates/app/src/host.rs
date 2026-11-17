//! Reveal-in-Finder, copy path, and folder picking. Port of gpuix host-actions
//! and folder-picker.

use std::io::Write;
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

pub fn copy_text(text: &str) -> bool {
    if cfg!(target_os = "macos") {
        return pipe_to(&["pbcopy"], text);
    }
    pipe_to(&["wl-copy"], text) || pipe_to(&["xclip", "-selection", "clipboard"], text)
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

fn pipe_to(args: &[&str], text: &str) -> bool {
    let Some((cmd, rest)) = args.split_first() else {
        return false;
    };
    let mut child = match Command::new(cmd)
        .args(rest)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => child,
        Err(_) => return false,
    };
    if let Some(stdin) = child.stdin.as_mut() {
        if stdin.write_all(text.as_bytes()).is_err() {
            return false;
        }
    }
    child.wait().map(|status| status.success()).unwrap_or(false)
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
}
