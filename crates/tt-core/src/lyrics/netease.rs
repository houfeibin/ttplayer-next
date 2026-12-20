/// NetEase Cloud Music lyrics provider — direct weapi integration.
///
/// Mirrors jitwxs/163MusicLyrics `NetEaseMusicNativeApi.cs` + `NetEaseMusicApi.cs`:
/// - Search: `POST /weapi/cloudsearch/get/web`
/// - Lyrics: `POST /weapi/song/lyric` (fields `lv`/`tv`/`rv`/`yv` request
///   original / translated / romanized / verbatim-YRC lyrics)
///
/// All requests are weapi-encrypted (see [`crate::lyrics::crypto::WeapiCrypto`]).
/// A user-supplied cookie (e.g. `MUSIC_U=...`) unlocks login-gated lyrics; the
/// provider also works without one for public content.
use crate::lyrics::crypto::WeapiCrypto;
use crate::lyrics::lrc_convert::yrc_to_enhanced_lrc;
use crate::lyrics::parser::{LrcFile, parse_lrc};
use crate::lyrics::provider::{LyricSearchResult, LyricsProvider, NETEASE_SOURCE};
use anyhow::Result;
use reqwest::Client;

const BASE_URL: &str = "https://music.163.com";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

pub struct NetEaseProvider {
    client: Client,
}

impl NetEaseProvider {
    pub fn new() -> Self {
        let client = Client::builder()
            .user_agent(UA)
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .unwrap_or_default();
        Self { client }
    }

    /// Encrypt `raw_json` with weapi and POST it to `path`, returning the JSON
    /// response. `cookie` is forwarded as the `Cookie` header when non-empty.
    async fn weapi_post(
        &self,
        path: &str,
        raw_json: &str,
        cookie: &str,
    ) -> Result<serde_json::Value> {
        let crypto = WeapiCrypto::new();
        let (params, enc_sec_key) = crypto.encrypt(raw_json);
        let url = format!("{}{}?csrf_token=", BASE_URL, path);
        let mut req = self
            .client
            .post(&url)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .header("Referer", BASE_URL)
            .header("User-Agent", UA)
            .form(&[
                ("params", params.as_str()),
                ("encSecKey", enc_sec_key.as_str()),
            ]);
        if !cookie.is_empty() {
            req = req.header("Cookie", cookie);
        }
        let resp = req.send().await?;
        let json: serde_json::Value = resp.json().await?;
        Ok(json)
    }
}

impl Default for NetEaseProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait::async_trait]
impl LyricsProvider for NetEaseProvider {
    fn name(&self) -> &str {
        NETEASE_SOURCE
    }

    async fn search(&self, keyword: &str, cookie: &str) -> Result<Vec<LyricSearchResult>> {
        let raw = serde_json::json!({
            "csrf_token": "",
            "s": keyword,
            "type": "1",
            "limit": "20",
            "offset": "0"
        })
        .to_string();
        let json = self
            .weapi_post("/weapi/cloudsearch/get/web", &raw, cookie)
            .await?;
        let code = json.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
        if code != 200 {
            return Ok(Vec::new());
        }
        let songs = json
            .pointer("/result/songs")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(songs
            .iter()
            .filter_map(|s| {
                let id = s.get("id")?.as_i64()?.to_string();
                let title = s.get("name")?.as_str()?.to_string();
                let artist = s
                    .get("ar")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|a| a.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or("")
                    .to_string();
                let album = s
                    .get("al")
                    .and_then(|v| v.get("name"))
                    .and_then(|n| n.as_str())
                    .map(String::from);
                let duration_ms = s.get("dt").and_then(|v| v.as_u64());
                Some(LyricSearchResult {
                    id,
                    title,
                    artist,
                    album,
                    duration_ms,
                    source: NETEASE_SOURCE.to_string(),
                })
            })
            .collect())
    }

    async fn fetch_lrc(&self, id: &str, cookie: &str) -> Result<Option<LrcFile>> {
        let raw = serde_json::json!({
            "id": id,
            "os": "pc",
            "lv": "-1",
            "kv": "-1",
            "tv": "-1",
            "rv": "-1",
            "yv": "-1",
            "csrf_token": ""
        })
        .to_string();
        let json = self.weapi_post("/weapi/song/lyric", &raw, cookie).await?;
        let code = json.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
        if code != 200 {
            return Ok(None);
        }

        // Prefer verbatim YRC → enhanced LRC (populates LrcLine.words via parser).
        // Fall back to plain lrc.lyric when YRC is absent (non-karaoke tracks).
        let yrc = json
            .pointer("/yrc/lyric")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let lrc_text = if !yrc.is_empty() {
            yrc_to_enhanced_lrc(yrc)
        } else {
            json.pointer("/lrc/lyric")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        };
        if lrc_text.is_empty() {
            return Ok(None);
        }
        let lrc = parse_lrc(&lrc_text);
        if lrc.lines.is_empty() {
            Ok(None)
        } else {
            Ok(Some(lrc))
        }
    }
}
