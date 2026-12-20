use parking_lot::Mutex;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::thread::JoinHandle;
use std::time::Duration;
use tokio::sync::RwLock;
use tt_core::lyrics::{LyricsEngine, LyricsProviderRegistry};
use tt_core::player::{AudioPipeline, NextTrackProvider};
use tt_core::skin::SkinManager;
use tt_library::Library;
use tt_playlist::PlaylistManager;

/// Theme mode stored as u8: 0=light, 1=dark, 2=system
pub type ThemeMode = u8;

/// Wraps PlaylistManager to provide next-track lookup for crossfade.
struct PlaylistNextProvider {
    playlist: Arc<Mutex<PlaylistManager>>,
}

impl NextTrackProvider for PlaylistNextProvider {
    fn next_track(&self) -> Option<PathBuf> {
        let mut pl = self.playlist.lock();
        // 阶段 2.4: cue sub-tracks can't be crossfade-pre-buffered (the
        // next-track decoder has no start-offset support) — return None so
        // the mixer skips and playback rides the sub-track EOF boundary.
        if pl.active_mut().peek_next_is_cue() {
            return None;
        }
        // Use peek_next_path so the play mode is respected (Loop wraps, Random
        // avoids repeats, etc.) WITHOUT advancing current_index — the active
        // track is still playing and its index must not change until the
        // crossfade completes and a new track is explicitly requested.
        //
        // For Random mode, peek_next_path caches the picked index into
        // `pending_random_index` so the later `next()` call (after crossfade
        // completes) consumes the *same* track instead of rolling again.
        pl.active_mut().peek_next_path().map(PathBuf::from)
    }
}

/// Debounced persistence for the playlist.
///
/// Mutations call [`PlaylistSaver::mark_dirty`] instead of writing to disk
/// synchronously. A dedicated thread flushes at most once per
/// `FLUSH_INTERVAL_MS` while dirty, coalescing bursts of edits (add/remove/
/// reorder) into a single write so the command thread is never blocked on
/// disk I/O. On drop the thread performs a final flush so pending changes are
/// not lost when the app shuts down.
pub struct PlaylistSaver {
    playlist: Arc<Mutex<PlaylistManager>>,
    dirty: Arc<AtomicBool>,
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

pub(crate) const FLUSH_INTERVAL_MS: u64 = 500;
pub(crate) const SHUTDOWN_POLL_MS: u64 = 50;

impl PlaylistSaver {
    pub fn start(playlist: Arc<Mutex<PlaylistManager>>) -> Self {
        let dirty = Arc::new(AtomicBool::new(false));
        let shutdown = Arc::new(AtomicBool::new(false));
        let pl = playlist.clone();
        let dirty_c = dirty.clone();
        let shut_c = shutdown.clone();
        let handle = std::thread::spawn(move || {
            loop {
                // Sleep FLUSH_INTERVAL, polling for shutdown every SHUTDOWN_POLL
                // so a drop-induced shutdown is noticed promptly.
                let mut waited = 0u64;
                while waited < FLUSH_INTERVAL_MS {
                    if shut_c.load(Ordering::SeqCst) {
                        break;
                    }
                    let step = SHUTDOWN_POLL_MS.min(FLUSH_INTERVAL_MS - waited);
                    std::thread::sleep(Duration::from_millis(step));
                    waited += step;
                }
                if dirty_c.swap(false, Ordering::SeqCst) {
                    let pl = pl.lock();
                    pl.save();
                }
                if shut_c.load(Ordering::SeqCst) {
                    return;
                }
            }
        });
        Self {
            playlist,
            dirty,
            shutdown,
            handle: Some(handle),
        }
    }

    /// Mark the playlist as modified; it will be persisted within
    /// `FLUSH_INTERVAL_MS` (or immediately via [`PlaylistSaver::flush_now`]).
    pub fn mark_dirty(&self) {
        self.dirty.store(true, Ordering::SeqCst);
    }

    /// Force an immediate flush of any pending changes.
    pub fn flush_now(&self) {
        if self.dirty.swap(false, Ordering::SeqCst) {
            let pl = self.playlist.lock();
            pl.save();
        }
    }
}

impl Drop for PlaylistSaver {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            // Join so the final flush (if pending) completes before exit.
            let _ = h.join();
        }
    }
}

/// Debounced persistence for the media library.
///
/// Mirrors [`PlaylistSaver`]: mutations call [`LibrarySaver::mark_dirty`]
/// instead of writing synchronously, and a dedicated thread flushes at most
/// once per `FLUSH_INTERVAL_MS`. The library is much smaller than a scan
/// result (cover art is excluded) so synchronous `save()` calls during a scan
/// are also acceptable; the saver exists to coalesce rapid edit bursts.
pub struct LibrarySaver {
    library: Arc<Mutex<Library>>,
    dirty: Arc<AtomicBool>,
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl LibrarySaver {
    pub fn start(library: Arc<Mutex<Library>>) -> Self {
        let dirty = Arc::new(AtomicBool::new(false));
        let shutdown = Arc::new(AtomicBool::new(false));
        let lib = library.clone();
        let dirty_c = dirty.clone();
        let shut_c = shutdown.clone();
        let handle = std::thread::spawn(move || {
            loop {
                let mut waited = 0u64;
                while waited < FLUSH_INTERVAL_MS {
                    if shut_c.load(Ordering::SeqCst) {
                        break;
                    }
                    let step = SHUTDOWN_POLL_MS.min(FLUSH_INTERVAL_MS - waited);
                    std::thread::sleep(Duration::from_millis(step));
                    waited += step;
                }
                if dirty_c.swap(false, Ordering::SeqCst) {
                    let lib = lib.lock();
                    if let Err(e) = lib.save() {
                        tracing::warn!("library save failed: {}", e);
                    }
                }
                if shut_c.load(Ordering::SeqCst) {
                    return;
                }
            }
        });
        Self {
            library,
            dirty,
            shutdown,
            handle: Some(handle),
        }
    }

    /// Mark the library as modified; it will be persisted within
    /// `FLUSH_INTERVAL_MS` (or immediately via [`LibrarySaver::flush_now`]).
    pub fn mark_dirty(&self) {
        self.dirty.store(true, Ordering::SeqCst);
    }

    /// Force an immediate flush of any pending changes. Called after a scan
    /// completes and on application exit so the on-disk library is never stale.
    pub fn flush_now(&self) {
        if self.dirty.swap(false, Ordering::SeqCst) {
            let lib = self.library.lock();
            if let Err(e) = lib.save() {
                tracing::warn!("library flush_now failed: {}", e);
            }
        }
    }
}

impl Drop for LibrarySaver {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

/// Application global state
pub struct AppState {
    pub player: Arc<Mutex<AudioPipeline>>,
    pub playlist: Arc<Mutex<PlaylistManager>>,
    /// Debounced playlist persistence (replaces synchronous `save()` in commands).
    pub playlist_saver: PlaylistSaver,
    /// Media library (album/artist/genre aggregation). Loaded on startup from
    /// `library.json` and refreshed whenever `library_scan` runs.
    pub library: Arc<Mutex<Library>>,
    /// Debounced library persistence (mirrors `playlist_saver`).
    pub library_saver: LibrarySaver,
    /// Set to `true` while a scan is running so the frontend can show a
    /// progress indicator and reject concurrent scans.
    pub library_scanning: Arc<AtomicBool>,
    /// Play history (阶段 4.2): newest-first, capped at 500 entries.
    pub history: Arc<Mutex<crate::history::History>>,
    /// Debounced history persistence (mirrors `playlist_saver`).
    pub history_saver: crate::history::HistorySaver,
    /// Per-tick listen tracker driven by the event push thread (阶段 4.2).
    pub history_tracker: Arc<Mutex<crate::history::HistoryTracker>>,
    /// 媒体库自动更新开关（阶段 4.3，持久化到配置目录）。
    pub library_watch_enabled: Arc<AtomicBool>,
    /// 示波器可视化开关（阶段 4.4）：开启且播放中时 payload 附带 scope。
    pub scope_enabled: Arc<AtomicBool>,
    pub lyrics: Arc<Mutex<LyricsEngine>>,
    /// Shared, reusable lyrics provider registry (supports runtime config +
    /// keeps per-provider LRC caches alive across searches).
    pub lyrics_providers: Arc<RwLock<LyricsProviderRegistry>>,
    pub skin: Arc<Mutex<SkinManager>>,
    /// Current theme mode: 0 = light, 1 = dark, 2 = follow system
    pub theme_mode: Arc<AtomicU8>,
    /// Desktop lyrics runtime settings (font size / lock / family / style / color).
    pub desktop_lyrics: Arc<Mutex<crate::commands::desktop_lyrics::DesktopLyricsSettings>>,
    /// Set to `true` on app exit so background threads (event push, etc.) can
    /// wind down gracefully instead of running an infinite loop.
    pub shutdown: Arc<AtomicBool>,
}

impl AppState {
    pub fn new() -> Self {
        // Restore persisted playlists on startup (falls back to default).
        let playlist = Arc::new(Mutex::new(PlaylistManager::load_or_default()));
        let player = Arc::new(Mutex::new(AudioPipeline::new()));

        // Wire up crossfade: player auto-fetches next track from playlist
        {
            let provider: Arc<dyn NextTrackProvider> = Arc::new(PlaylistNextProvider {
                playlist: playlist.clone(),
            });
            player.lock().set_next_track_provider(provider);
        }

        let playlist_saver = PlaylistSaver::start(playlist.clone());

        // Restore persisted media library on startup (falls back to empty).
        let library = Arc::new(Mutex::new(Library::load_or_default()));
        let library_saver = LibrarySaver::start(library.clone());

        // Play history (阶段 4.2)
        let history = Arc::new(Mutex::new(crate::history::History::load_or_default()));
        let history_saver = crate::history::HistorySaver::start(history.clone());

        // Seed built-in skins to the runtime skin directory on first launch
        // so users can edit or delete them as individual files.
        let skin = SkinManager::new();
        if let Err(e) = skin.ensure_skins_on_disk() {
            tracing::warn!("Failed to seed skins to disk: {}", e);
        }

        let theme_mode = Arc::new(AtomicU8::new(crate::commands::theme::load_theme_mode()));

        let desktop_lyrics = crate::commands::desktop_lyrics::load_settings();

        let lyrics_providers = {
            let mut reg = LyricsProviderRegistry::with_defaults();
            for (provider, cookie) in crate::commands::lyrics::load_cookies() {
                reg.set_cookie(&provider, cookie);
            }
            Arc::new(RwLock::new(reg))
        };

        Self {
            player,
            playlist,
            playlist_saver,
            library,
            library_saver,
            library_scanning: Arc::new(AtomicBool::new(false)),
            history,
            history_saver,
            history_tracker: Arc::new(Mutex::new(crate::history::HistoryTracker::default())),
            library_watch_enabled: Arc::new(AtomicBool::new(
                crate::library_watch::load_watch_enabled(),
            )),
            scope_enabled: Arc::new(AtomicBool::new(false)),
            lyrics: Arc::new(Mutex::new(LyricsEngine::new())),
            lyrics_providers,
            skin: Arc::new(Mutex::new(skin)),
            theme_mode,
            desktop_lyrics,
            shutdown: Arc::new(AtomicBool::new(false)),
        }
    }
}
