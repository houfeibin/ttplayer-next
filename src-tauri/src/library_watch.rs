//! 媒体库目录自动监听（阶段 4.3）。
//!
//! notify watcher 以递归模式监听 `library.scanned_root`；文件系统事件经
//! 1s 防抖合并后触发增量扫描（`Library::scan_paths_delta`，路径集合未变化
//! 时不读任何标签）。扫描进行中收到的事件被丢弃（合并到下一次事件）。
//! "自动更新"开关关闭时 watcher 空转（不扫描、不写盘），开关状态持久化
//! 到配置目录。
//!
//! 锁顺序：library → (saver 线程再锁 library)。本模块在锁 library 前后
//! 不持有 player/playlist 锁，满足 player → playlist → library → history。

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::RecvTimeoutError;
use std::time::Duration;

use notify::{RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;

/// Debounce window: wait this long after the last FS event before scanning.
const DEBOUNCE_MS: u64 = 1000;
/// Idle poll interval (checks the stop flag / root changes / enabled flag).
const POLL_MS: u64 = 500;

fn watch_enabled_path() -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("ttplayer-next")
        .join("library_watch_enabled")
}

/// Load the persisted auto-update toggle (default ON).
pub fn load_watch_enabled() -> bool {
    match std::fs::read_to_string(watch_enabled_path()) {
        Ok(s) => s.trim() != "0",
        Err(_) => true,
    }
}

fn persist_watch_enabled(enabled: bool) {
    let path = watch_enabled_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, if enabled { "1" } else { "0" });
}

/// Handle for the watcher thread; dropping it stops the thread.
pub struct LibraryWatchHandle {
    stop: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl Drop for LibraryWatchHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

/// Spawn the watcher thread. Failures to create the watcher are logged and
/// non-fatal (auto-update simply stays off).
pub fn start(app: AppHandle) -> LibraryWatchHandle {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_c = stop.clone();
    let handle = std::thread::spawn(move || {
        let (tx, rx) = std::sync::mpsc::channel();
        // Keep `tx` alive for re-creating the watcher when scanned_root
        // changes — every watcher instance gets its own clone.
        let mut watcher = match notify::recommended_watcher(tx.clone()) {
            Ok(w) => Some(w),
            Err(e) => {
                tracing::warn!("library watcher unavailable: {}", e);
                None
            }
        };
        let mut watched_root: Option<String> = None;

        loop {
            if stop_c.load(Ordering::SeqCst) {
                tracing::info!("library watcher shutting down");
                break;
            }

            // Track scanned_root changes (library_scan / library_clear can
            // change it at runtime). Re-create the watcher to drop stale
            // watches on the old root.
            let root = {
                let state = app.state::<AppState>();
                let lib = state.library.lock();
                lib.scanned_root.clone()
            };
            if root.is_empty() {
                // Dropping the watcher unregisters all its watches.
                if watcher.take().is_some() {
                    watched_root = None;
                }
            } else if watched_root.as_deref() != Some(root.as_str()) {
                match notify::recommended_watcher(tx.clone()) {
                    Ok(w) => {
                        let mut w = w;
                        match w.watch(Path::new(&root), RecursiveMode::Recursive) {
                            Ok(()) => {
                                watcher = Some(w);
                                watched_root = Some(root);
                                tracing::info!("library watcher watching {:?}", watched_root);
                            }
                            Err(e) => {
                                tracing::warn!("library watch failed on {:?}: {}", root, e);
                                drop(watcher.take());
                                watched_root = None;
                            }
                        }
                    }
                    Err(e) => {
                        tracing::warn!("library watcher re-create failed: {}", e);
                        drop(watcher.take());
                        watched_root = None;
                    }
                }
            }

            // Wait for the next FS event (or idle-poll timeout).
            match rx.recv_timeout(Duration::from_millis(POLL_MS)) {
                Ok(_event) => {
                    // Debounce: drain further events for DEBOUNCE_MS.
                    loop {
                        match rx.recv_timeout(Duration::from_millis(DEBOUNCE_MS)) {
                            Ok(_) => continue,
                            Err(RecvTimeoutError::Timeout) => break,
                            Err(RecvTimeoutError::Disconnected) => return,
                        }
                    }
                    process_delta(&app);
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });
    LibraryWatchHandle {
        stop,
        handle: Some(handle),
    }
}

/// Run one debounced incremental scan and notify the frontend on change.
fn process_delta(app: &AppHandle) {
    let state = app.state::<AppState>();
    // 扫描进行中 → 事件合并到下一次（手动扫描的结果已包含新文件）。
    if state.library_scanning.load(Ordering::SeqCst) {
        tracing::info!("library watcher: scan in progress, event coalesced");
        return;
    }
    // 自动更新开关关闭 → 丢弃事件（下次开启后由新的 FS 事件触发）。
    if !state.library_watch_enabled.load(Ordering::SeqCst) {
        return;
    }
    let roots: Vec<PathBuf> = {
        let lib = state.library.lock();
        if lib.scanned_root.is_empty() {
            return;
        }
        vec![PathBuf::from(&lib.scanned_root)]
    };

    // Scan a CLONE so the library lock is never held across the (possibly
    // slow) full rescan; swap in only when something changed.
    let mut candidate = state.library.lock().clone();
    match candidate.scan_paths_delta(&roots) {
        Ok(true) => {
            let summary = candidate.summary();
            {
                let mut lib = state.library.lock();
                *lib = candidate;
            }
            state.library_saver.mark_dirty();
            state.library_saver.flush_now();
            tracing::info!("library watcher: delta applied ({:?})", summary);
            let _ = app.emit("library-updated", &summary);
        }
        Ok(false) => {}
        Err(e) => tracing::warn!("library watcher delta scan failed: {}", e),
    }
}

// ――― Tauri commands ―――

/// Get the auto-update toggle (default true).
#[tauri::command]
pub async fn library_watch_get_enabled(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    Ok(state.library_watch_enabled.load(Ordering::SeqCst))
}

/// Set the auto-update toggle and persist it.
#[tauri::command]
pub async fn library_watch_set_enabled(
    state: tauri::State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    state.library_watch_enabled.store(enabled, Ordering::SeqCst);
    persist_watch_enabled(enabled);
    Ok(())
}
