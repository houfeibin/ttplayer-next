//! Minimal CUE sheet parser (阶段 2.4).
//!
//! Supports the single-image layout used by the vast majority of rips:
//! one `FILE` (or several, each with its own `TRACK` group), `TRACK nn
//! AUDIO` with `TITLE` / `PERFORMER` / `INDEX mm:ss:ff` lines. Per the
//! upgrade plan the track start is `INDEX 01` (falling back to `INDEX 00`)
//! and the end boundary is the next track's `INDEX 00` when present,
//! otherwise the next track's `INDEX 01`; the last track plays to EOF.
//!
//! Encoding: UTF-8 (with or without BOM) first; legacy GBK/Big5/Shift-JIS
//! sheets are detected with `chardetng` and converted, mirroring the LRC
//! loader behavior in `tt-core`.

use std::path::{Path, PathBuf};

/// One expanded sub-track ready for playlist insertion.
#[derive(Debug, Clone, PartialEq)]
pub struct CueTrackDef {
    /// 1-based track number as written in the cue sheet.
    pub number: u32,
    /// Absolute path of the audio file this track plays from.
    pub audio_file: PathBuf,
    pub start_ms: u64,
    /// `None` = play to end of file (last track).
    pub end_ms: Option<u64>,
    pub title: Option<String>,
    pub artist: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct RawTrack {
    number: u32,
    title: Option<String>,
    performer: Option<String>,
    /// INDEX 00 (pre-gap start).
    index00: Option<u64>,
    /// INDEX 01 (track start); falls back to INDEX 00 when absent.
    index01: Option<u64>,
}

#[derive(Debug, Clone, PartialEq)]
struct FileGroup {
    audio: PathBuf,
    tracks: Vec<RawTrack>,
}

/// `mm:ss:ff` (ff = 1/75 s) → milliseconds.
fn time_to_ms(mm: u64, ss: u64, ff: u64) -> u64 {
    mm * 60_000 + ss * 1_000 + (ff * 1000) / 75
}

/// Decode cue bytes: UTF-8 BOM → strict UTF-8 → chardetng fallback.
fn decode_text(bytes: &[u8]) -> String {
    // UTF-8 BOM
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        if let Ok(s) = String::from_utf8(bytes[3..].to_vec()) {
            return s;
        }
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    let encoding = detector.guess(None, true);
    encoding.decode(bytes).0.into_owned()
}

/// Extract a quoted value from a line: everything between the first and last
/// double quote. Returns `None` when the line has no quotes.
fn quoted_value(line: &str) -> Option<String> {
    let first = line.find('"')?;
    let last = line.rfind('"')?;
    if last > first {
        Some(line[first + 1..last].to_string())
    } else {
        None
    }
}

/// Parse `mm:ss:ff` (allowing ss > 59 as some tools emit mm:sss).
fn parse_index_time(token: &str) -> Option<u64> {
    let parts: Vec<&str> = token.split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let mm: u64 = parts[0].trim().parse().ok()?;
    let ss: u64 = parts[1].trim().parse().ok()?;
    let ff: u64 = parts[2].trim().parse().ok()?;
    Some(time_to_ms(mm, ss, ff))
}

/// Parse a cue sheet and resolve audio file paths relative to its directory.
pub fn parse(cue_path: &Path) -> anyhow::Result<Vec<CueTrackDef>> {
    let bytes =
        std::fs::read(cue_path).map_err(|e| anyhow::anyhow!("read cue {:?}: {}", cue_path, e))?;
    let text = decode_text(&bytes);
    let dir = cue_path.parent().unwrap_or_else(|| Path::new("."));

    let mut groups: Vec<FileGroup> = Vec::new();
    let mut album_performer: Option<String> = None;

    let mut current_track: Option<RawTrack> = None;
    let mut in_track = false;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with(';') || line.starts_with("//") {
            continue;
        }
        let upper = line.to_uppercase();
        if upper.starts_with("FILE ") {
            if let Some(name) = quoted_value(line) {
                let group = groups.last_mut();
                if let Some(g) = group {
                    // Close the pending track before switching files.
                    let pending = current_track.take();
                    if let Some(t) = pending {
                        g.tracks.push(t);
                    }
                }
                let resolved = dir.join(&name);
                groups.push(FileGroup {
                    audio: resolved,
                    tracks: Vec::new(),
                });
                in_track = false;
            }
            continue;
        }
        if upper.starts_with("TRACK ") {
            // Flush the previous track into its group.
            if let (Some(g), Some(t)) = (groups.last_mut(), current_track.take()) {
                g.tracks.push(t);
            }
            let number = line
                .split_whitespace()
                .nth(1)
                .and_then(|n| n.parse::<u32>().ok())
                .unwrap_or(0);
            current_track = Some(RawTrack {
                number,
                title: None,
                performer: None,
                index00: None,
                index01: None,
            });
            in_track = true;
            continue;
        }
        if upper.starts_with("TITLE ") {
            if let Some(v) = quoted_value(line) {
                if in_track {
                    if let Some(t) = current_track.as_mut() {
                        t.title.get_or_insert(v);
                    }
                }
                // Album-level TITLE is unused for per-track display.
            }
            continue;
        }
        if upper.starts_with("PERFORMER ") {
            if let Some(v) = quoted_value(line) {
                if in_track {
                    if let Some(t) = current_track.as_mut() {
                        t.performer.get_or_insert(v);
                    }
                } else if album_performer.is_none() {
                    album_performer = Some(v);
                }
            }
            continue;
        }
        if upper.starts_with("INDEX ") {
            let mut it = line.split_whitespace();
            // INDEX
            let _ = it.next();
            let index_no = it.next().unwrap_or("");
            let time = it.next().and_then(parse_index_time);
            if let (Ok(no), Some(ms)) = (index_no.parse::<u32>(), time) {
                if let Some(t) = current_track.as_mut() {
                    match no {
                        0 => t.index00 = Some(ms),
                        1 => t.index01 = Some(ms),
                        _ => {} // higher indexes hidden in the pre-gap: ignored
                    }
                }
            }
            continue;
        }
        // REM, FLAGS, CATALOG, ISRC, CDTEXT... — ignored.
    }
    if let (Some(g), Some(t)) = (groups.last_mut(), current_track.take()) {
        g.tracks.push(t);
    }

    // Expand: start = INDEX01 (fallback INDEX00); end = next track's INDEX00
    // (fallback next INDEX01); last track → None (EOF). Boundaries never
    // cross FILE groups.
    let mut out = Vec::new();
    for group in &groups {
        for (i, t) in group.tracks.iter().enumerate() {
            let start = t.index01.or(t.index00);
            let Some(start) = start else { continue };
            let end = group
                .tracks
                .get(i + 1)
                .and_then(|n| n.index00.or(n.index01));
            out.push(CueTrackDef {
                number: t.number,
                audio_file: group.audio.clone(),
                start_ms: start,
                end_ms: end,
                title: t.title.clone(),
                artist: t.performer.clone().or_else(|| album_performer.clone()),
            });
        }
    }
    if out.is_empty() {
        anyhow::bail!("cue {:?} contains no playable tracks", cue_path);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_cue(dir: &Path, content: &str) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let p = dir.join("test.cue");
        std::fs::write(&p, content).unwrap();
        p
    }

    #[test]
    fn parses_utf8_cue_with_pregap() {
        let dir = std::env::temp_dir().join("ttplaylist_cue_utf8");
        let _ = std::fs::remove_dir_all(&dir);
        let cue = write_cue(
            &dir,
            r#"TITLE "Album"
PERFORMER "Album Artist"
FILE "image.flac" WAVE
  TRACK 01 AUDIO
    TITLE "First"
    PERFORMER "A One"
    INDEX 00 00:00:00
    INDEX 01 00:02:00
  TRACK 02 AUDIO
    TITLE "Second"
    PERFORMER "A Two"
    INDEX 00 05:00:00
    INDEX 01 05:03:00
"#,
        );
        let tracks = parse(&cue).unwrap();
        assert_eq!(tracks.len(), 2);
        // mm:ss:ff — INDEX 01 00:02:00 = 2 s; track 2's INDEX 00 05:00:00 = 5 min.
        assert_eq!(tracks[0].start_ms, 2_000);
        assert_eq!(tracks[0].end_ms, Some(300_000));
        assert_eq!(tracks[0].title.as_deref(), Some("First"));
        assert_eq!(tracks[0].artist.as_deref(), Some("A One"));
        assert_eq!(
            tracks[0].audio_file,
            dir.join("image.flac"),
            "audio path resolves relative to the cue"
        );
        // Last track: no end boundary → plays to EOF.
        assert_eq!(tracks[1].start_ms, 303_000);
        assert_eq!(tracks[1].end_ms, None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_gbk_cue() {
        let dir = std::env::temp_dir().join("ttplaylist_cue_gbk");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (encoded, _, _) = encoding_rs::GBK
            .encode("TITLE \"中文专辑\"\nPERFORMER \"歌手\"\nFILE \"a.flac\" WAVE\n  TRACK 01 AUDIO\n    TITLE \"第一轨\"\n    INDEX 01 00:01:00\n");
        std::fs::write(dir.join("gbk.cue"), encoded).unwrap();
        let tracks = parse(&dir.join("gbk.cue")).unwrap();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].title.as_deref(), Some("第一轨"));
        assert_eq!(tracks[0].artist.as_deref(), Some("歌手"));
        assert_eq!(tracks[0].start_ms, 1_000);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn time_conversion_uses_75fps() {
        assert_eq!(time_to_ms(0, 0, 0), 0);
        assert_eq!(time_to_ms(1, 2, 75), 63_000, "1min + 2s + 75 frames (1s)");
        assert_eq!(time_to_ms(0, 0, 37), 493, "37/75 s rounds down to 493ms");
    }
}
