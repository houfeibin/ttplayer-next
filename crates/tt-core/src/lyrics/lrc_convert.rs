/// Verbatim (word-timed) lyric format converters.
///
/// Both NetEase (YRC) and QQ Music (QRC) ship word-level timing in bespoke
/// formats. This module converts them into the standard *enhanced LRC* form
/// (`[mm:ss.xx]<mm:ss.xx>word <mm:ss.xx>word`) that the existing
/// [`crate::lyrics::parser::parse_lrc`] already understands — its
/// `parse_enhanced_words` helper then populates `LrcLine.words`.
///
/// Reference: jitwxs/163MusicLyrics `VerbatimLyricUtils.cs`.

/// Format milliseconds as `[mm:ss.xx]` (centisecond precision, matching the
/// LRC timestamp parser).
fn fmt_ts(ms: u32) -> String {
    let min = ms / 60_000;
    let sec = (ms % 60_000) / 1_000;
    let cs = (ms % 1_000) / 10;
    format!("[{:02}:{:02}.{:02}]", min, sec, cs)
}

/// Format milliseconds as `mm:ss.xx` (for the `<...>` word tags).
fn fmt_ts_bare(ms: u32) -> String {
    let min = ms / 60_000;
    let sec = (ms % 60_000) / 1_000;
    let cs = (ms % 1_000) / 10;
    format!("{:02}:{:02}.{:02}", min, sec, cs)
}

/// Convert NetEase YRC to enhanced LRC.
///
/// YRC line shape:
/// ```text
/// [start_ms,duration_ms](offset_ms,duration_ms,0)字 (offset,dur,0)字 ...
/// ```
/// becomes:
/// ```text
/// [mm:ss.xx]<mm:ss.xx>字 <mm:ss.xx>字
/// ```
/// where each word's absolute time is `start_ms + offset_ms`.
pub fn yrc_to_enhanced_lrc(yrc: &str) -> String {
    let mut out = String::new();
    for line in yrc.lines() {
        let line = line.trim();
        if line.is_empty() || !line.starts_with('[') {
            continue;
        }
        let close = match line.find(']') {
            Some(i) => i,
            None => continue,
        };
        let header = &line[1..close];
        let parts: Vec<&str> = header.split(',').collect();
        if parts.len() < 2 {
            continue;
        }
        let start_ms: u32 = match parts[0].parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let rest = &line[close + 1..];

        let words = parse_yrc_words(rest, start_ms);

        if words.is_empty() {
            // No word timings — emit a plain line (text unavailable from YRC
            // header alone; callers usually fall back to lrc.lyric in this case).
            out.push_str(&fmt_ts(start_ms));
            out.push('\n');
        } else {
            out.push_str(&fmt_ts(start_ms));
            for (ms, w) in &words {
                out.push_str(&format!("<{}>{}", fmt_ts_bare(*ms), w));
            }
            out.push('\n');
        }
    }
    out
}

/// Parse the `(offset,dur,0)字` tail of a YRC line into `(abs_ms, word)` pairs.
fn parse_yrc_words(rest: &str, start_ms: u32) -> Vec<(u32, String)> {
    let mut words = Vec::new();
    let mut chars = rest.chars().peekable();
    while chars.peek().is_some() {
        match chars.peek() {
            Some('(') => {
                chars.next();
                let mut inner = String::new();
                while let Some(&c) = chars.peek() {
                    if c == ')' {
                        chars.next();
                        break;
                    }
                    inner.push(c);
                    chars.next();
                }
                let inner_parts: Vec<&str> = inner.split(',').collect();
                let offset_ms: u32 = inner_parts
                    .first()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);
                // Word text extends until the next '(' or end of line.
                let mut word = String::new();
                while let Some(&c) = chars.peek() {
                    if c == '(' {
                        break;
                    }
                    word.push(c);
                    chars.next();
                }
                let word = word.trim().to_string();
                if !word.is_empty() {
                    words.push((start_ms + offset_ms, word));
                }
            }
            _ => {
                chars.next();
            }
        }
    }
    words
}

/// Convert QQ Music QRC to enhanced LRC (added in M5).
///
/// QRC line shape:
/// ```text
/// [start_ms,duration_ms]字(offset_ms,duration_ms)字(offset,dur)...
/// ```
pub fn qrc_to_enhanced_lrc(qrc: &str) -> String {
    let mut out = String::new();
    for line in qrc.lines() {
        let line = line.trim();
        if line.is_empty() || !line.starts_with('[') {
            continue;
        }
        let close = match line.find(']') {
            Some(i) => i,
            None => continue,
        };
        let header = &line[1..close];
        let parts: Vec<&str> = header.split(',').collect();
        if parts.len() < 2 {
            continue;
        }
        let start_ms: u32 = match parts[0].parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let rest = &line[close + 1..];

        let words = parse_qrc_words(rest, start_ms);

        if words.is_empty() {
            out.push_str(&fmt_ts(start_ms));
            out.push('\n');
        } else {
            out.push_str(&fmt_ts(start_ms));
            for (ms, w) in &words {
                out.push_str(&format!("<{}>{}", fmt_ts_bare(*ms), w));
            }
            out.push('\n');
        }
    }
    out
}

/// Parse QRC `字(offset,dur)` tail into `(abs_ms, word)` pairs.
fn parse_qrc_words(rest: &str, start_ms: u32) -> Vec<(u32, String)> {
    let mut words = Vec::new();
    let mut chars = rest.chars().peekable();
    let mut word = String::new();
    while let Some(&c) = chars.peek() {
        if c == '(' {
            // Flush current word
            let w = word.trim().to_string();
            word.clear();
            chars.next(); // consume '('
            let mut inner = String::new();
            while let Some(&ic) = chars.peek() {
                if ic == ')' {
                    chars.next();
                    break;
                }
                inner.push(ic);
                chars.next();
            }
            let inner_parts: Vec<&str> = inner.split(',').collect();
            let offset_ms: u32 = inner_parts
                .first()
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
            if !w.is_empty() {
                words.push((start_ms + offset_ms, w));
            }
        } else {
            word.push(c);
            chars.next();
        }
    }
    // Trailing word without timing (rare) — attach at line start.
    let w = word.trim().to_string();
    if !w.is_empty() && words.is_empty() {
        words.push((start_ms, w));
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lyrics::parser::parse_lrc;

    #[test]
    fn yrc_basic_conversion() {
        let yrc = "[12340,3200](0,800,0)你 (800,1200,0)好";
        let enhanced = yrc_to_enhanced_lrc(yrc);
        assert!(enhanced.contains("[00:12.34]"), "line tag: {}", enhanced);
        assert!(enhanced.contains("<00:12.34>你"), "word 1: {}", enhanced);
        assert!(enhanced.contains("<00:13.14>好"), "word 2: {}", enhanced);
    }

    #[test]
    fn yrc_produces_word_timings_via_parser() {
        let yrc = "[12340,3200](0,800,0)你 (800,1200,0)好";
        let enhanced = yrc_to_enhanced_lrc(yrc);
        let lrc = parse_lrc(&enhanced);
        assert_eq!(lrc.lines.len(), 1);
        let words = lrc.lines[0].words.as_ref().expect("words populated");
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "你");
        assert_eq!(words[0].time_ms, 12340);
        assert_eq!(words[1].text, "好");
        assert_eq!(words[1].time_ms, 13140);
    }

    #[test]
    fn yrc_skips_malformed_lines() {
        let yrc = "garbage line\n[12340,3200](0,800,0)你";
        let enhanced = yrc_to_enhanced_lrc(yrc);
        assert_eq!(enhanced.matches('你').count(), 1);
    }

    #[test]
    fn qrc_basic_conversion() {
        // [start,dur]字(offset,dur)字(offset,dur)
        let qrc = "[12340,3200]你(0,800)好(800,1200)";
        let enhanced = qrc_to_enhanced_lrc(qrc);
        assert!(enhanced.contains("[00:12.34]"), "line tag: {}", enhanced);
        assert!(enhanced.contains("<00:12.34>你"), "word 1: {}", enhanced);
        assert!(enhanced.contains("<00:13.14>好"), "word 2: {}", enhanced);
    }

    #[test]
    fn qrc_produces_word_timings_via_parser() {
        let qrc = "[12340,3200]你(0,800)好(800,1200)";
        let enhanced = qrc_to_enhanced_lrc(qrc);
        let lrc = parse_lrc(&enhanced);
        assert_eq!(lrc.lines.len(), 1);
        let words = lrc.lines[0].words.as_ref().expect("words populated");
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "你");
        assert_eq!(words[0].time_ms, 12340);
        assert_eq!(words[1].text, "好");
        assert_eq!(words[1].time_ms, 13140);
    }
}
