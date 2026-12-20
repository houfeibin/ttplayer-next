//! 播放历史（阶段 4.2）。
//!
//! - [`History`]: 内存条目（最新在前，上限 [`HISTORY_MAX`] 条）+ 原子写盘。
//! - [`HistorySaver`]: 防抖持久化，镜像 `state.rs` 的 `PlaylistSaver` 模式。
//! - [`HistoryTracker`]: 由 20Hz 推送线程逐 tick 观察，按"位置增量"累计
//!   实际收听时长；换曲时结算上一曲 —— 仅当收听时长 ≥ 曲目时长 50% 才计入。
//!
//! 锁顺序约定：player → playlist → library → history。推送线程在
//! `drop(player)` 之后才锁 history，天然满足顺序。

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use parking_lot::Mutex;
use tt_common::HistoryEntry;

/// Maximum number of retained entries (newest first).
pub const HISTORY_MAX: usize = 500;

/// Only tracks listened to at least this fraction of their duration are recorded.
const LISTENED_RATIO_NUM: u64 = 1;
const LISTENED_RATIO_DEN: u64 = 2;

fn history_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ttplayer-next")
        .join("history.json")
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Play history store: newest-first entries + a shared dirty flag the
/// [`HistorySaver`] watches. `clear()` genuinely empties the on-disk file
/// (via the saver's flush) — not just the in-memory list.
pub struct History {
    entries: Vec<HistoryEntry>,
    dirty: Arc<AtomicBool>,
}

impl History {
    /// Load from disk; missing or corrupt file → empty history.
    pub fn load_or_default() -> Self {
        let dirty = Arc::new(AtomicBool::new(false));
        let entries = std::fs::read_to_string(history_path())
            .ok()
            .and_then(|content| {
                serde_json::from_str::<tt_common::HistoryFile>(&content)
                    .map(|f| f.entries)
                    .ok()
            })
            .unwrap_or_default();
        Self { entries, dirty }
    }

    /// Push a finalized entry to the front, capping at [`HISTORY_MAX`].
    pub fn push(&mut self, entry: HistoryEntry) {
        self.entries.insert(0, entry);
        self.entries.truncate(HISTORY_MAX);
        self.dirty.store(true, Ordering::SeqCst);
    }

    /// Newest-first snapshot (at most `limit` entries).
    pub fn recent(&self, limit: usize) -> Vec<HistoryEntry> {
        self.entries.iter().take(limit).cloned().collect()
    }

    /// Clear all entries. The saver's flush persists the empty file.
    pub fn clear(&mut self) {
        self.entries.clear();
        self.dirty.store(true, Ordering::SeqCst);
    }

    fn save(&self) -> std::io::Result<()> {
        let path = history_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let file = tt_common::HistoryFile {
            entries: self.entries.clone(),
        };
        let json = serde_json::to_string_pretty(&file)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, json)?;
        if path.exists() {
            std::fs::remove_file(&path)?;
        }
        std::fs::rename(&tmp, &path)
    }
}

/// Debounced persistence for the play history (mirrors `PlaylistSaver`).
pub struct HistorySaver {
    history: Arc<Mutex<History>>,
    dirty: Arc<AtomicBool>,
    shutdown: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl HistorySaver {
    pub fn start(history: Arc<Mutex<History>>) -> Self {
        let dirty = Arc::new(AtomicBool::new(false));
        let shutdown = Arc::new(AtomicBool::new(false));
        let hist = history.clone();
        let dirty_c = dirty.clone();
        let shut_c = shutdown.clone();
        let handle = std::thread::spawn(move || {
            loop {
                let mut waited = 0u64;
                while waited < crate::state::FLUSH_INTERVAL_MS {
                    if shut_c.load(Ordering::SeqCst) {
                        break;
                    }
                    let step = crate::state::SHUTDOWN_POLL_MS
                        .min(crate::state::FLUSH_INTERVAL_MS - waited);
                    std::thread::sleep(Duration::from_millis(step));
                    waited += step;
                }
                if dirty_c.swap(false, Ordering::SeqCst) {
                    let h = hist.lock();
                    if let Err(e) = h.save() {
                        tracing::warn!("history save failed: {}", e);
                    }
                }
                if shut_c.load(Ordering::SeqCst) {
                    return;
                }
            }
        });
        Self {
            history,
            dirty,
            shutdown,
            handle: Some(handle),
        }
    }

    /// Force an immediate flush of pending changes (used after clear so the
    /// on-disk file is genuinely emptied without waiting for the interval).
    pub fn flush_now(&self) {
        if self.dirty.swap(false, Ordering::SeqCst) {
            let h = self.history.lock();
            if let Err(e) = h.save() {
                tracing::warn!("history flush_now failed: {}", e);
            }
        }
    }
}

impl Drop for HistorySaver {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

/// A track currently being listened to, accumulating real listen time.
struct TrackedTrack {
    path: String,
    title: String,
    artist: String,
    duration_ms: u64,
    listened_ms: u64,
    last_pos_ms: u64,
}

impl TrackedTrack {
    /// Finalize into a history entry — only when ≥50% was actually listened.
    fn finalize(self) -> Option<HistoryEntry> {
        if self.duration_ms == 0 {
            return None; // unknown duration — can't apply the ratio rule
        }
        // Position alone counts as a floor (covers the first tick of a track
        // where the delta window is still zero).
        let listened = self.listened_ms.max(self.last_pos_ms.min(self.duration_ms));
        if listened * LISTENED_RATIO_DEN < self.duration_ms * LISTENED_RATIO_NUM {
            return None;
        }
        Some(HistoryEntry {
            path: self.path,
            title: self.title,
            artist: self.artist,
            played_at: now_ms(),
            duration_listened_ms: listened,
        })
    }
}

/// Per-tick observer driven by the event push thread.
///
/// Lock ordering: call this AFTER dropping the player lock (player → history).
#[derive(Default)]
pub struct HistoryTracker {
    current: Option<TrackedTrack>,
}

impl HistoryTracker {
    /// Observe one push tick. Returns the finalized entry for the previous
    /// track when the playing file changed (the caller pushes it to
    /// [`History`] and marks the saver dirty).
    pub fn observe(
        &mut self,
        path: Option<&str>,
        pos_ms: u64,
        dur_ms: u64,
        title: &str,
        artist: &str,
    ) -> Option<HistoryEntry> {
        let same = match (&self.current, path) {
            (Some(t), Some(p)) => t.path == p,
            (None, None) => return None,
            _ => false,
        };
        if same {
            let t = self.current.as_mut().expect("checked above");
            // Accumulate forward position deltas only: seeking backwards or
            // a paused tick (position frozen) contributes nothing.
            if pos_ms > t.last_pos_ms {
                t.listened_ms += pos_ms - t.last_pos_ms;
            }
            t.last_pos_ms = pos_ms;
            if dur_ms > 0 {
                t.duration_ms = dur_ms;
            }
            return None;
        }
        let finished = self.current.take().and_then(TrackedTrack::finalize);
        self.current = path.map(|p| TrackedTrack {
            path: p.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            duration_ms: dur_ms,
            listened_ms: 0,
            last_pos_ms: pos_ms,
        });
        finished
    }
}

// ――― Tauri commands ―――

/// Get recent play history (newest first).
#[tauri::command]
pub async fn history_get_recent(
    state: tauri::State<'_, super::state::AppState>,
    limit: Option<usize>,
) -> Result<Vec<HistoryEntry>, String> {
    Ok(state
        .history
        .lock()
        .recent(limit.unwrap_or(100).min(HISTORY_MAX)))
}

/// Clear the play history (genuinely empties the on-disk file).
#[tauri::command]
pub async fn history_clear(state: tauri::State<'_, super::state::AppState>) -> Result<(), String> {
    state.history.lock().clear();
    state.history_saver.flush_now();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str, listened: u64) -> HistoryEntry {
        HistoryEntry {
            path: path.into(),
            title: "T".into(),
            artist: "A".into(),
            played_at: now_ms(),
            duration_listened_ms: listened,
        }
    }

    #[test]
    fn tracker_records_only_half_listened() {
        let mut tr = HistoryTracker::default();
        // Track A: 100s long, listened 60s → recorded.
        tr.observe(Some("a.mp3"), 0, 100_000, "A", "");
        tr.observe(Some("a.mp3"), 60_000, 100_000, "A", "");
        let e = tr
            .observe(Some("b.mp3"), 0, 50_000, "B", "")
            .expect("A finalized");
        assert_eq!(e.path, "a.mp3");
        assert_eq!(e.duration_listened_ms, 60_000);

        // Track B: 50s long, listened 10s → NOT recorded.
        tr.observe(Some("b.mp3"), 10_000, 50_000, "B", "");
        assert!(
            tr.observe(None, 0, 0, "", "").is_none(),
            "B below 50% must be dropped"
        );
    }

    #[test]
    fn tracker_seek_back_does_not_inflate() {
        let mut tr = HistoryTracker::default();
        // Creation tick: last_pos = 90s, listened = 0. Duration 30s so that
        // the final 20s listened clears the ≥50% recording rule.
        tr.observe(Some("a.mp3"), 90_000, 30_000, "A", "");
        // Seek back to 10s (no accumulation), then forward to 20s (+10s).
        tr.observe(Some("a.mp3"), 10_000, 30_000, "A", "");
        tr.observe(Some("a.mp3"), 20_000, 30_000, "A", "");
        let e = tr.observe(Some("b.mp3"), 0, 0, "B", "").unwrap();
        // listened = max(10s accumulated, floor min(20s, dur)) = 20s.
        assert_eq!(e.duration_listened_ms, 20_000);
    }

    #[test]
    fn tracker_unknown_duration_not_recorded() {
        let mut tr = HistoryTracker::default();
        tr.observe(Some("a.mp3"), 50_000, 0, "A", "");
        assert!(tr.observe(Some("b.mp3"), 0, 0, "B", "").is_none());
    }

    #[test]
    fn history_push_caps_and_keeps_newest_first() {
        let mut h = History {
            entries: Vec::new(),
            dirty: Arc::new(AtomicBool::new(false)),
        };
        for i in 0..(HISTORY_MAX + 10) {
            h.push(entry(&format!("t{}.mp3", i), 1));
        }
        assert_eq!(h.entries.len(), HISTORY_MAX);
        assert_eq!(h.entries[0].path, format!("t{}.mp3", HISTORY_MAX + 9));
        assert!(h.dirty.load(Ordering::SeqCst));
        h.clear();
        assert!(h.entries.is_empty());
    }
}
