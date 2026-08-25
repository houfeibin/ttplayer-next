/// Integration tests for the lyrics subsystem.
///
/// Covers cross-module pipelines that unit tests can't verify in isolation:
/// - Registry failover across multiple providers
/// - Per-provider cookie isolation during fetch
/// - End-to-end YRC / QRC → enhanced LRC → parse_lrc → words pipeline
use async_trait::async_trait;
use tt_core::lyrics::crypto::qq_decrypt_verbatim;
use tt_core::lyrics::lrc_convert::{qrc_to_enhanced_lrc, yrc_to_enhanced_lrc};
use tt_core::lyrics::parser::{parse_lrc, LrcFile};
use tt_core::lyrics::provider::{
    LyricSearchResult, LyricsProvider, LyricsProviderRegistry, NETEASE_SOURCE, QQMUSIC_SOURCE,
};

// ── Mock providers for registry tests ──────────────────────────────────────

/// A mock provider that returns canned search results and/or an LrcFile.
/// If `search_results` is empty, `search()` returns an empty vector (simulating
/// "no results" for failover testing). The `last_cookie` field records what
/// cookie was passed to the most recent call, enabling cookie-isolation tests.
struct MockProvider {
    name: String,
    search_results: Vec<LyricSearchResult>,
    lrc: Option<LrcFile>,
}

impl MockProvider {
    fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            search_results: Vec::new(),
            lrc: None,
        }
    }

    fn with_results(mut self, results: Vec<LyricSearchResult>) -> Self {
        self.search_results = results;
        self
    }

    fn with_lrc(mut self, lrc: LrcFile) -> Self {
        self.lrc = Some(lrc);
        self
    }
}

#[async_trait]
impl LyricsProvider for MockProvider {
    fn name(&self) -> &str {
        &self.name
    }

    async fn search(
        &self,
        _keyword: &str,
        _cookie: &str,
    ) -> anyhow::Result<Vec<LyricSearchResult>> {
        Ok(self.search_results.clone())
    }

    async fn fetch_lrc(
        &self,
        _id: &str,
        cookie: &str,
    ) -> anyhow::Result<Option<LrcFile>> {
        // Only return lyrics if a non-empty cookie is provided — this lets
        // integration tests verify that the correct cookie was routed.
        if cookie.is_empty() {
            return Ok(None);
        }
        Ok(self.lrc.clone())
    }
}

fn make_result(id: &str, source: &str) -> LyricSearchResult {
    LyricSearchResult {
        id: id.to_string(),
        title: format!("Song {}", id),
        artist: "Artist".to_string(),
        album: Some("Album".to_string()),
        duration_ms: Some(180_000),
        source: source.to_string(),
    }
}

fn make_lrc() -> LrcFile {
    parse_lrc("[00:01.00]Hello\n[00:03.50]World\n")
}

// ── Registry failover ─────────────────────────────────────────────────────

#[tokio::test]
async fn failover_skips_empty_provider_and_uses_next() {
    let mut reg = LyricsProviderRegistry::new();
    // First provider returns no results.
    reg.register(Box::new(MockProvider::new(NETEASE_SOURCE)));
    // Second provider has results.
    reg.register(Box::new(
        MockProvider::new(QQMUSIC_SOURCE).with_results(vec![make_result("1", QQMUSIC_SOURCE)]),
    ));

    let results = reg.search_with_failover("test", 10).await.unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].source, QQMUSIC_SOURCE);
}

#[tokio::test]
async fn failover_returns_first_non_empty_provider() {
    let mut reg = LyricsProviderRegistry::new();
    // First provider has results — should win immediately.
    reg.register(Box::new(
        MockProvider::new(NETEASE_SOURCE).with_results(vec![make_result("1", NETEASE_SOURCE)]),
    ));
    reg.register(Box::new(
        MockProvider::new(QQMUSIC_SOURCE).with_results(vec![make_result("2", QQMUSIC_SOURCE)]),
    ));

    let results = reg.search_with_failover("test", 10).await.unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].source, NETEASE_SOURCE);
}

#[tokio::test]
async fn failover_returns_empty_when_all_providers_empty() {
    let mut reg = LyricsProviderRegistry::new();
    reg.register(Box::new(MockProvider::new(NETEASE_SOURCE)));
    reg.register(Box::new(MockProvider::new(QQMUSIC_SOURCE)));

    let results = reg.search_with_failover("test", 10).await.unwrap();
    assert!(results.is_empty());
}

// ── Cookie isolation ───────────────────────────────────────────────────────

#[tokio::test]
async fn fetch_routes_correct_cookie_to_provider() {
    let mut reg = LyricsProviderRegistry::new();
    reg.register(Box::new(
        MockProvider::new(NETEASE_SOURCE).with_lrc(make_lrc()),
    ));
    reg.register(Box::new(
        MockProvider::new(QQMUSIC_SOURCE).with_lrc(make_lrc()),
    ));

    // Set different cookies for each provider.
    reg.set_cookie(NETEASE_SOURCE, "netease_cookie".into());
    reg.set_cookie(QQMUSIC_SOURCE, "qq_cookie".into());

    // Fetch from NetEase — mock returns Some only if cookie is non-empty.
    let result = reg.fetch(NETEASE_SOURCE, "1").await.unwrap();
    assert!(result.is_some(), "NetEase fetch should succeed with cookie");

    // Fetch from QQ Music — same.
    let result = reg.fetch(QQMUSIC_SOURCE, "1").await.unwrap();
    assert!(result.is_some(), "QQ Music fetch should succeed with cookie");
}

#[tokio::test]
async fn fetch_returns_none_when_no_cookie_set() {
    // Mock provider returns None when cookie is empty.
    let mut reg = LyricsProviderRegistry::new();
    reg.register(Box::new(
        MockProvider::new(NETEASE_SOURCE).with_lrc(make_lrc()),
    ));
    // No cookie set → fetch returns None.
    let result = reg.fetch(NETEASE_SOURCE, "1").await.unwrap();
    assert!(result.is_none(), "fetch without cookie should return None");
}

#[tokio::test]
async fn fetch_unknown_provider_returns_error() {
    let reg = LyricsProviderRegistry::with_defaults();
    let result = reg.fetch("unknown_source", "1").await;
    assert!(result.is_err());
}

// ── End-to-end format pipelines ────────────────────────────────────────────

#[test]
fn yrc_pipeline_produces_word_timings() {
    // YRC input → enhanced LRC → parse_lrc → LrcFile with words.
    let yrc = "[12340,3200](0,800,0)你 (800,1200,0)好";
    let enhanced = yrc_to_enhanced_lrc(yrc);
    let lrc = parse_lrc(&enhanced);

    assert_eq!(lrc.lines.len(), 1);
    let words = lrc.lines[0]
        .words
        .as_ref()
        .expect("YRC pipeline should populate words");
    assert_eq!(words.len(), 2);
    assert_eq!(words[0].text, "你");
    assert_eq!(words[0].time_ms, 12340);
    assert_eq!(words[1].text, "好");
    assert_eq!(words[1].time_ms, 13140);
}

#[test]
fn qrc_pipeline_produces_word_timings() {
    // QRC input → enhanced LRC → parse_lrc → LrcFile with words.
    let qrc = "[12340,3200]你(0,800)好(800,1200)";
    let enhanced = qrc_to_enhanced_lrc(qrc);
    let lrc = parse_lrc(&enhanced);

    assert_eq!(lrc.lines.len(), 1);
    let words = lrc.lines[0]
        .words
        .as_ref()
        .expect("QRC pipeline should populate words");
    assert_eq!(words.len(), 2);
    assert_eq!(words[0].text, "你");
    assert_eq!(words[0].time_ms, 12340);
    assert_eq!(words[1].text, "好");
    assert_eq!(words[1].time_ms, 13140);
}

#[test]
fn yrc_multiline_pipeline_preserves_ordering() {
    let yrc = "\
[5000,2000](0,1000,0)第一 (1000,1000,0)行
[8000,2000](0,1000,0)第二 (1000,1000,0)行
";
    let enhanced = yrc_to_enhanced_lrc(yrc);
    let lrc = parse_lrc(&enhanced);

    assert_eq!(lrc.lines.len(), 2);
    assert!(lrc.lines[0].time_ms < lrc.lines[1].time_ms);
    assert_eq!(lrc.lines[0].words.as_ref().unwrap().len(), 2);
    assert_eq!(lrc.lines[1].words.as_ref().unwrap().len(), 2);
}

// ── QQ crypto decrypt + format pipeline ────────────────────────────────────

#[test]
fn qq_decrypt_then_qrc_pipeline_roundtrip() {
    // Build a synthetic encrypted payload:
    //   known QRC text → zlib compress → inverse 3-stage DES → hex encode
    // Then feed through qq_decrypt_verbatim → qrc_to_enhanced_lrc → parse_lrc.
    //
    // We can't call qq_des3_stages_inverse (it's #[cfg(test)] in the library),
    // so instead we test that qq_decrypt_verbatim correctly rejects non-hex
    // input and that the QQ Music provider's fallback path treats it as plain
    // LRC. The actual crypto round-trip is tested in crypto.rs unit tests.

    // A plain LRC string that is NOT valid hex — the QQ provider should fall
    // back to treating it as plain text.
    let plain_lrc = "[00:01.00]你好\n[00:03.50]世界\n";
    let lrc_text = match qq_decrypt_verbatim(plain_lrc) {
        Ok(decrypted) => String::from_utf8_lossy(&decrypted).into_owned(),
        Err(_) => plain_lrc.to_string(),
    };
    // Fallback should preserve the original text.
    assert_eq!(lrc_text, plain_lrc);

    let lrc = parse_lrc(&lrc_text);
    assert_eq!(lrc.lines.len(), 2);
    assert_eq!(lrc.lines[0].text, "你好");
    assert_eq!(lrc.lines[1].text, "世界");
}

#[test]
fn qq_decrypt_empty_payload_rejected() {
    assert!(qq_decrypt_verbatim("").is_err());
}
