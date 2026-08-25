/// QQ Music lyrics provider — direct `musicu.fcg` integration.
///
/// Mirrors jitwxs/163MusicLyrics `QQMusicNativeApi.cs` + `QQMusicApi.cs`:
/// - Search: `POST u.y.qq.com/cgi-bin/musicu.fcg` with `SearchCgiService`
/// - Lyrics: `POST u.y.qq.com/cgi-bin/musicu.fcg` with `PlayLyricInfo`
///
/// The lyrics response uses a `crypt` field to indicate encoding:
/// - `crypt == 0`: `lyric`/`qrc` fields are **Base64-encoded** plain text (standard LRC or QRC)
/// - `crypt != 0`: fields are **hex-encoded** encrypted QRC, decrypted via
///   [`crate::lyrics::crypto::qq_decrypt_verbatim`] (3-stage DES-EDE2 + zlib)
///
/// A user-supplied cookie unlocks login-gated content; the provider also works
/// without one for public lyrics.
use crate::lyrics::crypto::qq_decrypt_verbatim;
use crate::lyrics::lrc_convert::qrc_to_enhanced_lrc;
use crate::lyrics::parser::{parse_lrc, LrcFile};
use crate::lyrics::provider::{LyricSearchResult, LyricsProvider, QQMUSIC_SOURCE};
use anyhow::Result;
use base64::Engine;
use reqwest::Client;

const BASE_URL: &str = "https://u.y.qq.com/cgi-bin/musicu.fcg";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

pub struct QQMusicProvider {
    client: Client,
}

impl QQMusicProvider {
    pub fn new() -> Self {
        let client = Client::builder()
            .user_agent(UA)
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .unwrap_or_default();
        Self { client }
    }

    /// POST a JSON body to `musicu.fcg`, returning the `req` sub-object from
    /// the response. `cookie` is forwarded as the `Cookie` header when set.
    async fn musicu_post(
        &self,
        module: &str,
        method: &str,
        param: serde_json::Value,
        cookie: &str,
    ) -> Result<serde_json::Value> {
        let body = serde_json::json!({
            "comm": { "ct": "19", "cv": "0" },
            "req": {
                "module": module,
                "method": method,
                "param": param,
            }
        });
        let mut req = self
            .client
            .post(BASE_URL)
            .header("Content-Type", "application/json")
            .header("Referer", "https://y.qq.com/")
            .header("User-Agent", UA)
            .json(&body);
        if !cookie.is_empty() {
            req = req.header("Cookie", cookie);
        }
        let resp = req.send().await?;
        let json: serde_json::Value = resp.json().await?;
        // Return the "req" sub-object (contains code + data).
        Ok(json.get("req").cloned().unwrap_or(serde_json::Value::Null))
    }
}

impl Default for QQMusicProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait::async_trait]
impl LyricsProvider for QQMusicProvider {
    fn name(&self) -> &str {
        QQMUSIC_SOURCE
    }

    async fn search(&self, keyword: &str, cookie: &str) -> Result<Vec<LyricSearchResult>> {
        let param = serde_json::json!({
            "query": keyword,
            "page_num": 1,
            "num_per_page": 20
        });
        let req_json = self
            .musicu_post(
                "music.search.SearchCgiService",
                "DoSearchForQQMusicDesktop",
                param,
                cookie,
            )
            .await?;
        let code = req_json.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Ok(Vec::new());
        }
        Ok(parse_search_results(&req_json))
    }

    async fn fetch_lrc(&self, id: &str, cookie: &str) -> Result<Option<LrcFile>> {
        let param = serde_json::json!({ "songMid": id });
        let req_json = self
            .musicu_post(
                "music.musichallSong.PlayLyricInfo",
                "GetPlayLyricInfo",
                param,
                cookie,
            )
            .await?;
        let code = req_json.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Ok(None);
        }
        let data = req_json.get("data").unwrap_or(&serde_json::Value::Null);
        let crypt = data.get("crypt").and_then(|v| v.as_i64()).unwrap_or(0);

        // Prefer the `qrc` field (verbatim word timings) when it contains a
        // string. When the song has no QRC, QQ Music returns `qrc: 0` (integer).
        let qrc_field = data.get("qrc").and_then(|v| v.as_str()).unwrap_or("");
        if !qrc_field.is_empty() {
            let qrc_text = decode_lyric_field(qrc_field, crypt);
            if !qrc_text.is_empty() && looks_like_qrc(&qrc_text) {
                let enhanced = qrc_to_enhanced_lrc(&qrc_text);
                if !enhanced.is_empty() {
                    let lrc = parse_lrc(&enhanced);
                    if !lrc.lines.is_empty() {
                        return Ok(Some(lrc));
                    }
                }
            }
        }

        // Fall back to the `lyric` field (standard LRC or sometimes plain QRC).
        let lyric_field = data.get("lyric").and_then(|v| v.as_str()).unwrap_or("");
        if lyric_field.is_empty() {
            return Ok(None);
        }

        let lrc_text = decode_lyric_field(lyric_field, crypt);
        if lrc_text.is_empty() {
            return Ok(None);
        }

        // QRC lines use `[start_ms,dur_ms]` headers; standard LRC uses
        // `[mm:ss.xx]`. Route to the correct converter.
        let enhanced = if looks_like_qrc(&lrc_text) {
            qrc_to_enhanced_lrc(&lrc_text)
        } else {
            lrc_text
        };
        if enhanced.is_empty() {
            return Ok(None);
        }
        let lrc = parse_lrc(&enhanced);
        if lrc.lines.is_empty() {
            Ok(None)
        } else {
            Ok(Some(lrc))
        }
    }
}

/// Decode a QQ Music lyric field based on the `crypt` indicator.
///
/// - `crypt == 0`: field is Base64-encoded plain text (LRC or QRC)
/// - `crypt != 0`: field is hex-encoded encrypted QRC → 3-stage DES + zlib
///
/// Falls back to returning the raw field string if decoding fails.
fn decode_lyric_field(field: &str, crypt: i64) -> String {
    if crypt == 0 {
        match base64::engine::general_purpose::STANDARD.decode(field) {
            Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Err(_) => field.to_string(),
        }
    } else {
        match qq_decrypt_verbatim(field) {
            Ok(decrypted) => String::from_utf8_lossy(&decrypted).into_owned(),
            Err(_) => field.to_string(),
        }
    }
}

/// Extract search results from a `musicu.fcg` search response.
///
/// Expected path: `req.data.body.song.list[]` with fields `mid`, `name`,
/// `singer[0].name`, `album.name`, `interval` (seconds).
fn parse_search_results(req_json: &serde_json::Value) -> Vec<LyricSearchResult> {
    let songs = req_json
        .pointer("/data/body/song/list")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    songs
        .iter()
        .filter_map(|s| {
            let id = s.get("mid")?.as_str()?.to_string();
            let title = s.get("name")?.as_str()?.to_string();
            let artist = s
                .get("singer")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.first())
                .and_then(|a| a.get("name"))
                .and_then(|n| n.as_str())
                .unwrap_or("")
                .to_string();
            let album = s
                .get("album")
                .and_then(|v| v.get("name"))
                .and_then(|n| n.as_str())
                .map(String::from);
            let duration_ms = s
                .get("interval")
                .and_then(|v| v.as_u64())
                .map(|secs| secs * 1000);
            Some(LyricSearchResult {
                id,
                title,
                artist,
                album,
                duration_ms,
                source: QQMUSIC_SOURCE.to_string(),
            })
        })
        .collect()
}

/// Heuristic: does `text` contain at least one QRC-style `[digits,digits]` line
/// header? Standard LRC uses `[mm:ss.xx]` which has a colon, not a comma.
fn looks_like_qrc(text: &str) -> bool {
    text.lines().any(|line| {
        let line = line.trim();
        if !line.starts_with('[') {
            return false;
        }
        let close = match line.find(']') {
            Some(i) => i,
            None => return false,
        };
        let header = &line[1..close];
        // QRC header: "start_ms,duration_ms" (both numeric).
        let parts: Vec<&str> = header.split(',').collect();
        parts.len() == 2 && parts.iter().all(|p| p.parse::<u64>().is_ok())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_search_results_extracts_song_fields() {
        let json = serde_json::json!({
            "code": 0,
            "data": {
                "body": {
                    "song": {
                        "list": [
                            {
                                "mid": "001x4WTA3YYcSC",
                                "name": "晴天",
                                "singer": [{ "name": "周杰伦" }],
                                "album": { "name": "叶惠美" },
                                "interval": 269
                            },
                            {
                                "mid": "002Zkt5EiiGKSN",
                                "name": "稻香",
                                "singer": [{ "name": "周杰伦" }],
                                "album": { "name": "魔杰座" },
                                "interval": 223
                            }
                        ]
                    }
                }
            }
        });
        let results = parse_search_results(&json);
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, "001x4WTA3YYcSC");
        assert_eq!(results[0].title, "晴天");
        assert_eq!(results[0].artist, "周杰伦");
        assert_eq!(results[0].album.as_deref(), Some("叶惠美"));
        assert_eq!(results[0].duration_ms, Some(269_000));
        assert_eq!(results[0].source, QQMUSIC_SOURCE);
    }

    #[test]
    fn parse_search_results_handles_missing_fields() {
        let json = serde_json::json!({
            "data": {
                "body": {
                    "song": {
                        "list": [
                            { "mid": "abc", "name": "No Album Song" }
                            // missing singer, album, interval
                        ]
                    }
                }
            }
        });
        let results = parse_search_results(&json);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, "abc");
        assert_eq!(results[0].artist, "");
        assert_eq!(results[0].album, None);
        assert_eq!(results[0].duration_ms, None);
    }

    #[test]
    fn parse_search_results_empty_list() {
        let json = serde_json::json!({
            "data": { "body": { "song": { "list": [] } } }
        });
        let results = parse_search_results(&json);
        assert!(results.is_empty());
    }

    #[test]
    fn parse_search_results_missing_song_path() {
        let json = serde_json::json!({ "code": 0, "data": {} });
        let results = parse_search_results(&json);
        assert!(results.is_empty());
    }

    #[test]
    fn looks_like_qrc_detects_qrc_format() {
        let qrc = "[12340,3200]你(0,800)好(800,1200)\n[15540,3000]世界(0,1500)";
        assert!(looks_like_qrc(qrc));
    }

    #[test]
    fn looks_like_qrc_rejects_standard_lrc() {
        let lrc = "[00:12.34]你好\n[00:15.54]世界";
        assert!(!looks_like_qrc(lrc));
    }

    #[test]
    fn looks_like_qrc_rejects_plain_text() {
        assert!(!looks_like_qrc("just some text without brackets"));
    }

    #[test]
    fn decode_lyric_field_base64_crypt0() {
        // crypt=0 → field is Base64-encoded plain LRC
        let plain_lrc = "[00:01.00]你好\n[00:03.50]世界\n";
        let encoded = base64::engine::general_purpose::STANDARD.encode(plain_lrc.as_bytes());
        let decoded = decode_lyric_field(&encoded, 0);
        assert_eq!(decoded, plain_lrc);
        assert!(!looks_like_qrc(&decoded));
        let lrc = parse_lrc(&decoded);
        assert_eq!(lrc.lines.len(), 2);
        assert_eq!(lrc.lines[0].text, "你好");
    }

    #[test]
    fn decode_lyric_field_hex_crypt1_fallback() {
        // crypt=1 but field is not valid hex → fall back to raw string
        let plain_lrc = "[00:01.00]你好\n[00:03.50]世界\n";
        let decoded = decode_lyric_field(plain_lrc, 1);
        assert_eq!(decoded, plain_lrc);
    }

    #[test]
    fn decode_lyric_field_base64_invalid_falls_back() {
        // crypt=0 but field is not valid Base64 → fall back to raw string
        let raw = "not valid base64!!!";
        let decoded = decode_lyric_field(raw, 0);
        assert_eq!(decoded, raw);
    }
}
