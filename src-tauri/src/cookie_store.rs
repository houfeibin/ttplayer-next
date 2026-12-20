//! Securely persist lyrics-provider cookies.
//!
//! Credentials are stored in the OS credential store — Windows Credential
//! Manager (DPAPI-backed), macOS Keychain, or Linux kernel keyutils — through
//! the `keyring` crate, instead of the previous plaintext JSON file.
//!
//! The legacy plaintext file (`~/.config/ttplayer-next/lyrics_cookies.json`)
//! is retained only as:
//!   * a one-time **migration source** — on first load its contents are copied
//!     into the credential store and the file is deleted, and
//!   * a **fallback** for systems without a usable credential store (best
//!     effort; a warning is logged).

use std::collections::HashMap;
use std::path::PathBuf;
#[cfg(test)]
use std::sync::atomic::{AtomicBool, Ordering};

/// Providers whose cookies are persisted.
const PROVIDERS: &[&str] = &["netease", "qqmusic"];

/// Keyring service name under which every provider cookie is stored.
const KEYRING_SERVICE: &str = "ttplayer-next";

/// Test hook: simulate an unusable OS credential store so the fallback and
/// migration paths can be exercised deterministically without touching a real
/// keyring.
#[cfg(test)]
static KEYRING_DISABLED: AtomicBool = AtomicBool::new(false);

/// Locate the legacy plaintext cookie file.
///
/// Overridable via `TTPLAYER_COOKIE_FILE` (used by tests and power users).
fn legacy_path() -> PathBuf {
    match std::env::var_os("TTPLAYER_COOKIE_FILE") {
        Some(p) => PathBuf::from(p),
        None => dirs::config_dir()
            .map(|d| d.join("ttplayer-next").join("lyrics_cookies.json"))
            .unwrap_or_else(|| PathBuf::from("lyrics_cookies.json")),
    }
}

/// Read one provider's cookie from the OS credential store.
///
/// `Ok(None)` means the store works but no credential is set; `Err(())` means
/// the store is unusable (caller should fall back to the legacy file).
fn keyring_read(provider: &str) -> Result<Option<String>, ()> {
    #[cfg(test)]
    if KEYRING_DISABLED.load(Ordering::SeqCst) {
        return Err(());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, provider).map_err(|_| ())?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(()),
    }
}

/// Write one provider's cookie to the OS credential store. An empty `cookie`
/// deletes the stored credential.
fn keyring_write(provider: &str, cookie: &str) -> Result<(), ()> {
    #[cfg(test)]
    if KEYRING_DISABLED.load(Ordering::SeqCst) {
        return Err(());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, provider).map_err(|_| ())?;
    if cookie.is_empty() {
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(()),
        }
    } else {
        entry.set_password(cookie).map_err(|_| ())
    }
}

fn read_legacy_file() -> HashMap<String, String> {
    let path = legacy_path();
    let content = match std::fs::read_to_string(&path) {
        Ok(c) => c,
        Err(_) => return HashMap::new(),
    };
    match serde_json::from_str::<HashMap<String, String>>(&content) {
        Ok(m) => m,
        Err(e) => {
            tracing::warn!(
                "Failed to parse legacy cookies file {}: {}",
                path.display(),
                e
            );
            HashMap::new()
        }
    }
}

fn write_legacy_file(cookies: &HashMap<String, String>) {
    let path = legacy_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    match serde_json::to_string_pretty(cookies) {
        Ok(json) => {
            if let Err(e) = std::fs::write(&path, json) {
                tracing::warn!(
                    "Failed to write legacy cookies file {}: {}",
                    path.display(),
                    e
                );
            }
        }
        Err(e) => tracing::warn!("Failed to serialize legacy cookies: {}", e),
    }
}

fn remove_legacy_file() {
    let path = legacy_path();
    if path.exists() {
        if let Err(e) = std::fs::remove_file(&path) {
            tracing::warn!(
                "Failed to remove legacy cookies file {}: {}",
                path.display(),
                e
            );
        }
    }
}

/// Load all persisted cookies.
///
/// Prefers the OS credential store. When the store is usable, any cookies left
/// in the legacy plaintext file are migrated in and the file is removed. When
/// the store is unusable, falls back to the legacy file.
pub fn load() -> HashMap<String, String> {
    let mut cookies: HashMap<String, String> = HashMap::new();
    let mut keyring_ok = false;
    for &p in PROVIDERS {
        match keyring_read(p) {
            Ok(Some(c)) => {
                cookies.insert(p.to_string(), c);
                keyring_ok = true;
            }
            Ok(None) => keyring_ok = true,
            Err(()) => {}
        }
    }

    if keyring_ok {
        // Credential store works: migrate un-migrated legacy cookies into it,
        // then delete the plaintext file (only when nothing was left behind).
        let legacy = read_legacy_file();
        let mut all_migrated = true;
        for (p, c) in legacy {
            if cookies.contains_key(&p) {
                continue;
            }
            match keyring_write(&p, &c) {
                Ok(()) => {
                    cookies.insert(p, c);
                }
                Err(()) => all_migrated = false,
            }
        }
        if all_migrated {
            remove_legacy_file();
        } else {
            tracing::warn!(
                "Some legacy cookies could not be migrated to the OS credential store; keeping the plaintext fallback file"
            );
        }
        return cookies;
    }

    // OS credential store unavailable → fall back to the legacy file.
    let legacy = read_legacy_file();
    for (p, c) in legacy {
        if PROVIDERS.contains(&p.as_str()) {
            cookies.insert(p, c);
        }
    }
    cookies
}

/// Persist the full cookie map.
///
/// Writes to the OS credential store (empty values clear the credential).
/// Falls back to the legacy plaintext file only when the store is unusable.
pub fn save(cookies: &HashMap<String, String>) {
    let mut ok = true;
    for &p in PROVIDERS {
        match cookies.get(p) {
            Some(c) if !c.is_empty() => {
                if keyring_write(p, c).is_err() {
                    ok = false;
                }
            }
            // Provider absent or empty → clear any stored credential.
            _ => {
                if keyring_write(p, "").is_err() {
                    ok = false;
                }
            }
        }
    }
    if ok {
        remove_legacy_file();
    } else {
        write_legacy_file(cookies);
        tracing::warn!(
            "OS credential store unavailable; lyrics cookies stored in plaintext fallback file"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;
    use std::sync::atomic::Ordering;

    /// Tests mutate process-global state (`TTPLAYER_COOKIE_FILE` and
    /// `KEYRING_DISABLED`), so they must run serially to avoid clobbering each
    /// other — otherwise a parallel test can point the legacy path at a real
    /// user cookie file.
    static TEST_LOCK: Mutex<()> = Mutex::new(());

    /// Point the legacy file at a unique temp path and run `test` with it.
    /// Always restores the env override and re-enables the keyring afterwards.
    fn with_temp_legacy(test: impl FnOnce(&PathBuf)) {
        let _guard = TEST_LOCK.lock().unwrap();
        let dir = std::env::temp_dir().join(format!("ttplayer-cookie-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("lyrics_cookies.json");
        let _ = fs::remove_file(&path);
        // SAFETY: serialized by TEST_LOCK, no other code reads this var.
        unsafe {
            std::env::set_var("TTPLAYER_COOKIE_FILE", &path);
        }
        test(&path);
        let _ = fs::remove_file(&path);
        // SAFETY: see above.
        unsafe {
            std::env::remove_var("TTPLAYER_COOKIE_FILE");
        }
        KEYRING_DISABLED.store(false, Ordering::SeqCst);
    }

    #[test]
    fn legacy_file_roundtrip() {
        with_temp_legacy(|path| {
            let mut cookies = HashMap::new();
            cookies.insert("netease".to_string(), "N=abc".to_string());
            cookies.insert("qqmusic".to_string(), "Q=def".to_string());
            write_legacy_file(&cookies);

            let loaded = read_legacy_file();
            assert_eq!(loaded, cookies);
            assert!(path.exists());

            remove_legacy_file();
            assert!(!path.exists());
        });
    }

    #[test]
    fn missing_legacy_file_reads_empty() {
        with_temp_legacy(|_| {
            let loaded = read_legacy_file();
            assert!(loaded.is_empty());
        });
    }

    #[test]
    fn load_falls_back_to_legacy_file_when_keyring_unavailable() {
        with_temp_legacy(|path| {
            KEYRING_DISABLED.store(true, Ordering::SeqCst);
            let mut cookies = HashMap::new();
            cookies.insert("netease".to_string(), "N=fallback".to_string());
            write_legacy_file(&cookies);

            let loaded = load();
            assert_eq!(
                loaded.get("netease").map(String::as_str),
                Some("N=fallback")
            );
            assert!(path.exists(), "fallback must keep the legacy file");
        });
    }

    #[test]
    fn save_falls_back_to_legacy_file_when_keyring_unavailable() {
        with_temp_legacy(|path| {
            KEYRING_DISABLED.store(true, Ordering::SeqCst);
            let mut cookies = HashMap::new();
            cookies.insert("qqmusic".to_string(), "Q=fallback".to_string());
            save(&cookies);

            let loaded = read_legacy_file();
            assert_eq!(
                loaded.get("qqmusic").map(String::as_str),
                Some("Q=fallback")
            );
            assert!(path.exists());
        });
    }

    #[test]
    fn unknown_providers_are_filtered_on_load() {
        with_temp_legacy(|_| {
            KEYRING_DISABLED.store(true, Ordering::SeqCst);
            let mut cookies = HashMap::new();
            cookies.insert("netease".to_string(), "N=1".to_string());
            cookies.insert("evil".to_string(), "X=1".to_string());
            write_legacy_file(&cookies);

            let loaded = load();
            assert!(loaded.contains_key("netease"));
            assert!(!loaded.contains_key("evil"));
        });
    }
}
