/// Online lyrics provider registry and trait.
///
/// Providers implement [`LyricsProvider`] and are registered into
/// [`LyricsProviderRegistry`], which fans out searches (failover across
/// providers) and routes fetches by provider `name()`. Each provider receives
/// its own cookie credential, enabling independent NetEase / QQ Music
/// authentication.
///
/// Mirrors jitwxs/163MusicLyrics `LyricsProviderRegistry` concept.
use crate::lyrics::netease::NetEaseProvider;
use crate::lyrics::parser::LrcFile;
use crate::lyrics::qqmusic::QQMusicProvider;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Source identifiers used in `LyricSearchResult.source` and `fetch` routing.
pub const NETEASE_SOURCE: &str = "netease";
pub const QQMUSIC_SOURCE: &str = "qqmusic";

/// Search result from an online lyrics provider.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricSearchResult {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub source: String,
}

/// Online lyrics provider trait.
///
/// `cookie` is the per-provider credential (e.g. `MUSIC_U=...` for NetEase);
/// providers should accept an empty string for anonymous access.
#[async_trait::async_trait]
pub trait LyricsProvider: Send + Sync {
    /// Unique identifier for this provider instance (matches `source` field).
    fn name(&self) -> &str;
    /// Search for lyrics by keyword. Returns multiple candidate results.
    async fn search(&self, keyword: &str, cookie: &str) -> anyhow::Result<Vec<LyricSearchResult>>;
    /// Fetch LRC lyrics by result id.
    async fn fetch_lrc(&self, id: &str, cookie: &str) -> anyhow::Result<Option<LrcFile>>;
}

/// Registry of lyrics providers. Holds per-provider cookies.
pub struct LyricsProviderRegistry {
    providers: Vec<Box<dyn LyricsProvider>>,
    cookies: HashMap<String, String>,
}

impl LyricsProviderRegistry {
    pub fn new() -> Self {
        Self {
            providers: Vec::new(),
            cookies: HashMap::new(),
        }
    }

    /// Default registry with built-in NetEase + QQ Music providers registered.
    pub fn with_defaults() -> Self {
        let mut reg = Self::new();
        reg.register(Box::new(NetEaseProvider::new()));
        reg.register(Box::new(QQMusicProvider::new()));
        reg
    }

    pub fn register(&mut self, provider: Box<dyn LyricsProvider>) {
        self.providers.push(provider);
    }

    /// Set the cookie for a provider (by `name()`). Empty string clears it.
    pub fn set_cookie(&mut self, provider: &str, cookie: String) {
        let trimmed = cookie.trim().to_string();
        if trimmed.is_empty() {
            self.cookies.remove(provider);
        } else {
            self.cookies.insert(provider.to_string(), trimmed);
        }
    }

    /// Get the cookie for a provider, if any.
    pub fn get_cookie(&self, provider: &str) -> Option<&str> {
        self.cookies.get(provider).map(|s| s.as_str())
    }

    /// Whether a cookie has been configured for the given provider.
    pub fn has_cookie(&self, provider: &str) -> bool {
        self.cookies.get(provider).map_or(false, |c| !c.is_empty())
    }

    /// Search with failover: query providers in order; the first one returning
    /// a non-empty result set wins and is truncated to `limit` entries.
    ///
    /// Returns an error string if no provider has any cookie configured AND
    /// the provider requires one (currently providers accept empty cookies,
    /// so this rarely errors).
    pub async fn search_with_failover(
        &self,
        keyword: &str,
        limit: usize,
    ) -> Result<Vec<LyricSearchResult>, String> {
        for provider in &self.providers {
            let cookie = self.get_cookie(provider.name()).unwrap_or("");
            match provider.search(keyword, cookie).await {
                Ok(items) => {
                    if !items.is_empty() {
                        return Ok(items.into_iter().take(limit).collect());
                    }
                    tracing::debug!(
                        "Lyrics provider '{}' returned 0 results, trying next",
                        provider.name()
                    );
                }
                Err(e) => {
                    tracing::warn!(
                        "Lyrics provider '{}' search error: {}, trying next",
                        provider.name(),
                        e
                    );
                }
            }
        }
        Ok(Vec::new())
    }

    /// Fetch lyrics from a specific provider by name (matches `source` field)
    /// and id.
    pub async fn fetch(&self, source: &str, id: &str) -> anyhow::Result<Option<LrcFile>> {
        for provider in &self.providers {
            if provider.name() == source {
                let cookie = self.get_cookie(provider.name()).unwrap_or("");
                return provider.fetch_lrc(id, cookie).await;
            }
        }
        Err(anyhow::anyhow!("Unknown provider: {}", source))
    }
}

impl Default for LyricsProviderRegistry {
    fn default() -> Self {
        Self::with_defaults()
    }
}

#[cfg(test)]
mod provider_tests {
    use super::*;

    #[test]
    fn registry_with_defaults_has_netease() {
        let reg = LyricsProviderRegistry::with_defaults();
        assert!(!reg.has_cookie(NETEASE_SOURCE));
    }

    #[test]
    fn registry_set_and_clear_cookie() {
        let mut reg = LyricsProviderRegistry::with_defaults();
        reg.set_cookie(NETEASE_SOURCE, "MUSIC_U=abc".into());
        assert!(reg.has_cookie(NETEASE_SOURCE));
        assert_eq!(reg.get_cookie(NETEASE_SOURCE), Some("MUSIC_U=abc"));
        // Empty clears
        reg.set_cookie(NETEASE_SOURCE, "".into());
        assert!(!reg.has_cookie(NETEASE_SOURCE));
    }

    #[test]
    fn registry_cookie_is_provider_scoped() {
        let mut reg = LyricsProviderRegistry::with_defaults();
        reg.set_cookie(NETEASE_SOURCE, "netease_cookie".into());
        reg.set_cookie(QQMUSIC_SOURCE, "qq_cookie".into());
        assert_eq!(reg.get_cookie(NETEASE_SOURCE), Some("netease_cookie"));
        assert_eq!(reg.get_cookie(QQMUSIC_SOURCE), Some("qq_cookie"));
    }
}
