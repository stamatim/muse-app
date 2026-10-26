use serde::{Deserialize, Serialize};

/// Camelot wheel codes, e.g. `8A` (A minor) or `8B` (C major).
pub type CamelotKey = String;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyNotation {
    Camelot,
    Musical,
}

pub const DEFAULT_KEY_NOTATION: KeyNotation = KeyNotation::Camelot;

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedKey {
    /// Canonical Mixed in Key code without a leading zero (`8A`).
    pub camelot: CamelotKey,
    /// 0–23: 1A, 1B, … 12B.
    pub order: u8,
    pub pitch_class: usize,
    pub minor: bool,
}

const CAMELOT_MAJOR: [u8; 12] = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const CAMELOT_MINOR: [u8; 12] = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];

const MUSICAL: &[(&str, &str)] = &[
    ("1A", "Abm"),
    ("1B", "B"),
    ("2A", "Ebm"),
    ("2B", "F#"),
    ("3A", "Bbm"),
    ("3B", "Db"),
    ("4A", "Fm"),
    ("4B", "Ab"),
    ("5A", "Cm"),
    ("5B", "Eb"),
    ("6A", "Gm"),
    ("6B", "Bb"),
    ("7A", "Dm"),
    ("7B", "F"),
    ("8A", "Am"),
    ("8B", "C"),
    ("9A", "Em"),
    ("9B", "G"),
    ("10A", "Bm"),
    ("10B", "D"),
    ("11A", "F#m"),
    ("11B", "A"),
    ("12A", "Dbm"),
    ("12B", "E"),
];

fn pitch_class(token: &str) -> Option<usize> {
    match token {
        "c" => Some(0),
        "c#" | "db" => Some(1),
        "d" => Some(2),
        "d#" | "eb" => Some(3),
        "e" | "fb" => Some(4),
        "e#" | "f" => Some(5),
        "f#" | "gb" => Some(6),
        "g" => Some(7),
        "g#" | "ab" => Some(8),
        "a" => Some(9),
        "a#" | "bb" => Some(10),
        "b" | "cb" | "h" => Some(11),
        _ => None,
    }
}

fn accidental(token: &str) -> Option<&'static str> {
    match token {
        "#" | "♯" | "sharp" => Some("#"),
        "b" | "♭" | "flat" => Some("b"),
        _ => None,
    }
}

fn from_camelot(n: u8, minor: bool) -> Option<ParsedKey> {
    if !(1..=12).contains(&n) {
        return None;
    }
    let letter = if minor { 'A' } else { 'B' };
    let camelot = format!("{n}{letter}");
    let table = if minor {
        &CAMELOT_MINOR
    } else {
        &CAMELOT_MAJOR
    };
    let pitch_class = table.iter().position(|slot| *slot == n)?;
    Some(ParsedKey {
        camelot,
        order: (n - 1) * 2 + u8::from(!minor),
        pitch_class,
        minor,
    })
}

fn from_pitch(pitch: usize, minor: bool) -> Option<ParsedKey> {
    let n = if minor {
        *CAMELOT_MINOR.get(pitch)?
    } else {
        *CAMELOT_MAJOR.get(pitch)?
    };
    from_camelot(n, minor)
}

pub(crate) fn collapse(value: &str) -> String {
    let mut out = String::new();
    let mut prev_space = false;
    for ch in value.trim().chars() {
        if ch.is_whitespace() {
            if !prev_space && !out.is_empty() {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out
}

fn strip_decorations(value: &str) -> String {
    let collapsed = collapse(value);
    let mut out = String::with_capacity(collapsed.len());
    for ch in collapsed.chars() {
        match ch {
            '|' | '·' | '•' => out.push('/'),
            '(' | ')' | '[' | ']' => out.push(' '),
            _ => out.push(ch),
        }
    }
    collapse(&out)
}

fn parse_wheel_token(raw: &str, modes: &[char], minor_mode: char) -> Option<ParsedKey> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() {
        return None;
    }
    let mut i = 0;
    while i < bytes.len() && bytes[i] == b'0' {
        i += 1;
    }
    let rest = &trimmed[i..];
    let mut digits = String::new();
    let mut chars = rest.chars().peekable();
    while let Some(ch) = chars.peek().copied() {
        if ch.is_ascii_digit() {
            digits.push(ch);
            chars.next();
        } else {
            break;
        }
    }
    if digits.is_empty() {
        return None;
    }
    let n: u8 = digits.parse().ok()?;
    if !(1..=12).contains(&n) {
        return None;
    }
    let mut leftover = String::new();
    for ch in chars {
        leftover.push(ch);
    }
    let leftover = leftover.trim();
    if leftover.chars().count() != 1 {
        return None;
    }
    let mode = leftover.chars().next()?.to_ascii_lowercase();
    if !modes.contains(&mode) {
        return None;
    }
    from_camelot(n, mode == minor_mode)
}

fn parse_camelot_token(raw: &str) -> Option<ParsedKey> {
    parse_wheel_token(raw, &['a', 'b'], 'a')
}

fn parse_open_key_token(raw: &str) -> Option<ParsedKey> {
    let parsed = parse_wheel_token(raw, &['m', 'd'], 'm')?;
    let n: u8 = parsed.camelot[..parsed.camelot.len() - 1].parse().ok()?;
    let camelot = ((n as i16 - 1 + 7).rem_euclid(12) + 1) as u8;
    from_camelot(camelot, parsed.minor)
}

fn replace_ci(haystack: &str, needle: &str, replacement: &str) -> String {
    let lower_needle = needle.to_ascii_lowercase();
    let mut out = String::with_capacity(haystack.len());
    let chars: Vec<char> = haystack.chars().collect();
    let needle_chars: Vec<char> = lower_needle.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if i + needle_chars.len() <= chars.len() {
            let slice: String = chars[i..i + needle_chars.len()].iter().collect();
            if slice.to_ascii_lowercase() == lower_needle {
                out.push_str(replacement);
                i += needle_chars.len();
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn parse_musical_token(raw: &str) -> Option<ParsedKey> {
    let cleaned = replace_ci(raw.trim(), "major", "maj");
    let cleaned = replace_ci(&cleaned, "minor", "min");
    let cleaned = cleaned.replace(['_', '-'], " ");
    let cleaned = collapse(&cleaned);
    parse_musical_spaced(&cleaned).or_else(|| {
        let compact: String = cleaned.chars().filter(|ch| !ch.is_whitespace()).collect();
        parse_musical_compact(&compact)
    })
}

fn parse_musical_spaced(cleaned: &str) -> Option<ParsedKey> {
    // /^([a-gh])(?:\s*([#b♯♭]|sharp|flat))?(?:\s*(maj|min|m))?\s*$/i
    let trimmed = cleaned.trim();
    let mut chars = trimmed.chars();
    let letter = chars.next()?.to_ascii_lowercase();
    if !matches!(letter, 'a'..='g' | 'h') {
        return None;
    }
    let rest = collapse(chars.as_str());
    let (acc, mode) = split_accidental_and_mode(&rest)?;
    finish_musical(letter, acc, mode)
}

fn parse_musical_compact(cleaned: &str) -> Option<ParsedKey> {
    // /^([a-gh])([#b♯♭])?(maj|min|m)\s*$/i on the compacted form
    let trimmed = cleaned.trim();
    let mut chars = trimmed.chars();
    let letter = chars.next()?.to_ascii_lowercase();
    if !matches!(letter, 'a'..='g' | 'h') {
        return None;
    }
    let rest = chars.as_str();
    let (acc, mode_src) = if let Some(stripped) = rest.strip_prefix(['#', 'b', '♯', '♭']) {
        let acc = if rest.starts_with('#') || rest.starts_with('♯') {
            "#"
        } else {
            "b"
        };
        (acc, stripped)
    } else {
        ("", rest)
    };
    let mode = match mode_src.to_ascii_lowercase().as_str() {
        "maj" | "min" | "m" => mode_src.to_ascii_lowercase(),
        _ => return None,
    };
    finish_musical(letter, acc, &mode)
}

fn split_accidental_and_mode(rest: &str) -> Option<(&str, &str)> {
    if rest.is_empty() {
        return Some(("", ""));
    }
    let lower = rest.to_ascii_lowercase();
    const ACCIDENTALS: &[&str] = &["sharp", "flat", "#", "♯", "b", "♭"];
    const MODES: &[&str] = &["maj", "min", "m"];
    for acc in ACCIDENTALS {
        if let Some(after) = strip_prefix_ci(&lower, rest, acc) {
            let after = after.trim();
            if after.is_empty() {
                return Some((*acc, ""));
            }
            for mode in MODES {
                if eq_ci(after, mode) {
                    return Some((*acc, *mode));
                }
            }
            return None;
        }
    }
    for mode in MODES {
        if eq_ci(&lower, mode) {
            return Some(("", *mode));
        }
    }
    None
}

fn strip_prefix_ci<'a>(lower: &str, original: &'a str, prefix: &str) -> Option<&'a str> {
    if lower.starts_with(prefix) {
        original.get(prefix.len()..).or_else(|| {
            let mut chars = original.chars();
            for _ in prefix.chars() {
                chars.next()?;
            }
            Some(chars.as_str())
        })
    } else {
        None
    }
}

fn eq_ci(value: &str, expected: &str) -> bool {
    value.eq_ignore_ascii_case(expected)
}

fn finish_musical(letter: char, acc_raw: &str, mode: &str) -> Option<ParsedKey> {
    let acc = accidental(&acc_raw.to_ascii_lowercase()).unwrap_or("");
    let token = format!("{letter}{acc}");
    let pitch = pitch_class(&token)?;
    let minor = mode == "min" || mode == "m";
    from_pitch(pitch, minor)
}

fn parse_one(raw: &str) -> Option<ParsedKey> {
    parse_camelot_token(raw)
        .or_else(|| parse_open_key_token(raw))
        .or_else(|| parse_musical_token(raw))
}

/// Normalize a tag spelling into one Camelot key. Unknown input is `None`.
pub fn parse_key(value: Option<&str>) -> Option<ParsedKey> {
    let value = value?;
    let prepared = strip_decorations(value);
    if prepared.is_empty() {
        return None;
    }
    if let Some(direct) = parse_one(&prepared) {
        return Some(direct);
    }
    for part in prepared.split('/') {
        if let Some(parsed) = parse_one(part) {
            return Some(parsed);
        }
    }
    None
}

pub fn camelot_of(value: Option<&str>) -> Option<CamelotKey> {
    parse_key(value).map(|parsed| parsed.camelot)
}

pub fn format_key(value: Option<&str>, notation: KeyNotation) -> String {
    let Some(parsed) = parse_key(value) else {
        return String::new();
    };
    if notation == KeyNotation::Musical {
        MUSICAL
            .iter()
            .find(|(code, _)| *code == parsed.camelot)
            .map(|(_, label)| (*label).to_string())
            .unwrap_or(parsed.camelot)
    } else {
        parsed.camelot
    }
}

pub fn resolve_key_notation(value: Option<&str>) -> KeyNotation {
    match value {
        Some("musical") => KeyNotation::Musical,
        _ => DEFAULT_KEY_NOTATION,
    }
}

pub fn musical_of(camelot: &str) -> Option<&'static str> {
    MUSICAL
        .iter()
        .find(|(code, _)| *code == camelot)
        .map(|(_, label)| *label)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn camelot(input: &str, expected: &str) {
        assert_eq!(
            parse_key(Some(input)).map(|parsed| parsed.camelot),
            Some(expected.to_string()),
            "input={input}"
        );
    }

    #[test]
    fn camelot_spellings_normalize() {
        camelot("8A", "8A");
        camelot("8a", "8A");
        camelot("08A", "8A");
        camelot("8 A", "8A");
        camelot("12B", "12B");
        camelot("01b", "1B");
    }

    #[test]
    fn open_key_maps_onto_camelot() {
        camelot("1m", "8A");
        camelot("1M", "8A");
        camelot("1d", "8B");
        camelot("1D", "8B");
        camelot("01m", "8A");
        camelot("2m", "9A");
        camelot("2d", "9B");
        camelot("12m", "7A");
        camelot("12d", "7B");
        camelot("6m", "1A");
        camelot("6d", "1B");
    }

    #[test]
    fn musical_spellings() {
        camelot("Am", "8A");
        camelot("A min", "8A");
        camelot("A minor", "8A");
        camelot("A-min", "8A");
        camelot("Amin", "8A");
        camelot("A MINOR", "8A");
        camelot("A", "11B");
        camelot("Amaj", "11B");
        camelot("A major", "11B");
        camelot("C", "8B");
        camelot("C major", "8B");
        camelot("F#m", "11A");
        camelot("F# min", "11A");
        camelot("Gb minor", "11A");
        camelot("Db", "3B");
        camelot("C#", "3B");
        camelot("Dbm", "12A");
        camelot("C#m", "12A");
        camelot("Bb", "6B");
        camelot("A#", "6B");
        camelot("Abm", "1A");
        camelot("G#m", "1A");
        camelot("H", "1B");
        camelot("Hm", "10A");
        camelot("F♯m", "11A");
        camelot("E♭", "5B");
    }

    #[test]
    fn combined_tag_strings() {
        camelot("8A / Am", "8A");
        camelot("Am / 8A", "8A");
        camelot("1m | A minor", "8A");
        camelot("(8A)", "8A");
    }

    #[test]
    fn unknown_text_is_rejected() {
        assert!(parse_key(Some("")).is_none());
        assert!(parse_key(Some("   ")).is_none());
        assert!(parse_key(Some("banana")).is_none());
        assert!(parse_key(Some("13A")).is_none());
        assert!(parse_key(Some("0A")).is_none());
        assert!(parse_key(Some("8C")).is_none());
        assert!(parse_key(Some("X minor")).is_none());
    }

    #[test]
    fn format_key_converts_both_ways() {
        assert_eq!(format_key(Some("8A"), KeyNotation::Camelot), "8A");
        assert_eq!(format_key(Some("8A"), KeyNotation::Musical), "Am");
        assert_eq!(format_key(Some("8B"), KeyNotation::Musical), "C");
        assert_eq!(format_key(Some("11A"), KeyNotation::Musical), "F#m");
        assert_eq!(format_key(Some("3B"), KeyNotation::Musical), "Db");
        assert_eq!(format_key(Some("Am"), KeyNotation::Camelot), "8A");
        assert_eq!(format_key(Some("1m"), KeyNotation::Musical), "Am");
        assert_eq!(format_key(None, KeyNotation::Camelot), "");
        assert_eq!(format_key(Some("nope"), KeyNotation::Musical), "");
    }

    #[test]
    fn every_camelot_slot_round_trips() {
        for n in 1..=12 {
            for mode in ['A', 'B'] {
                let code = format!("{n}{mode}");
                let musical = format_key(Some(&code), KeyNotation::Musical);
                assert!(!musical.is_empty(), "{code}");
                assert_eq!(parse_key(Some(&musical)).unwrap().camelot, code);
                assert_eq!(
                    parse_key(Some(&code)).unwrap().order,
                    (n - 1) * 2 + u8::from(mode == 'B')
                );
            }
        }
    }

    #[test]
    fn notation_defaults_to_camelot() {
        assert_eq!(resolve_key_notation(None), KeyNotation::Camelot);
        assert_eq!(resolve_key_notation(Some("camelot")), KeyNotation::Camelot);
        assert_eq!(resolve_key_notation(Some("musical")), KeyNotation::Musical);
        assert_eq!(resolve_key_notation(Some("other")), KeyNotation::Camelot);
    }
}
