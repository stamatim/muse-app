const MIN_BPM: f64 = 20.0;
const MAX_BPM: f64 = 400.0;

/// Parse a tag or inspector BPM. Accepts `128`, `128.5`, `128 BPM`.
pub fn parse_bpm_number(value: f64) -> Option<f64> {
    if value.is_finite() && (MIN_BPM..=MAX_BPM).contains(&value) {
        Some(value)
    } else {
        None
    }
}

pub fn parse_bpm_str(value: &str) -> Option<f64> {
    let replaced = value.trim().replace(',', ".");
    let without_label = strip_trailing_bpm(&replaced);
    let trimmed = without_label.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parsed = trimmed.parse::<f64>().ok()?;
    parse_bpm_number(parsed)
}

pub fn parse_bpm_opt(value: Option<&str>) -> Option<f64> {
    value.and_then(parse_bpm_str)
}

fn strip_trailing_bpm(value: &str) -> &str {
    let bytes = value.as_bytes();
    if bytes.len() >= 3 {
        let tail = &bytes[bytes.len() - 3..];
        if tail.eq_ignore_ascii_case(b"bpm") {
            return &value[..value.len() - 3];
        }
    }
    value
}

/// Whole numbers stay `128`; fractions show one decimal.
pub fn format_bpm(value: Option<f64>) -> String {
    let Some(value) = value.filter(|n| n.is_finite()) else {
        return String::new();
    };
    let rounded = (value * 10.0).round() / 10.0;
    if (rounded - rounded.round()).abs() < 0.05 {
        format!("{}", rounded.round() as i64)
    } else {
        format!("{rounded:.1}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_tag_spellings_djs_write() {
        assert_eq!(parse_bpm_str("128"), Some(128.0));
        assert_eq!(parse_bpm_str("128.5"), Some(128.5));
        assert_eq!(parse_bpm_str("128 BPM"), Some(128.0));
        assert_eq!(parse_bpm_str("128bpm"), Some(128.0));
        assert_eq!(parse_bpm_str("128,5"), Some(128.5));
        assert_eq!(parse_bpm_number(174.0), Some(174.0));
    }

    #[test]
    fn rejects_empty_and_out_of_range() {
        assert_eq!(parse_bpm_str(""), None);
        assert_eq!(parse_bpm_str("  "), None);
        assert_eq!(parse_bpm_str("fast"), None);
        assert_eq!(parse_bpm_str("10"), None);
        assert_eq!(parse_bpm_str("900"), None);
        assert_eq!(parse_bpm_number(f64::NAN), None);
    }

    #[test]
    fn format_drops_trailing_zeros() {
        assert_eq!(format_bpm(Some(128.0)), "128");
        assert_eq!(format_bpm(Some(128.5)), "128.5");
        assert_eq!(format_bpm(None), "");
    }
}
