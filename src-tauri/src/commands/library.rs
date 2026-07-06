//! Tauri commands for the media library.
//!
//! All heavy I/O (folder scan, tag reads) runs on `spawn_blocking` so the
//! command thread never stalls the async runtime. The `library_scanning`
//! flag on `AppState` lets the frontend poll progress without blocking on
//! the scan call itself.

use std::path::PathBuf;
use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::State;
use tt_library::{Library, LibrarySummary};

use crate::state::AppState;

/// Scan a folder tree and replace the in-memory library with the result.
/// Persists the new library via the debounced `LibrarySaver` (a final
/// `flush_now` is called so the file is written even if the app exits
/// immediately after). Returns a summary so the caller can show counts
/// without re-fetching the whole library.
#[tauri::command]
pub async fn library_scan(
    state: State<'_, AppState>,
    root: String,
) -> Result<LibrarySummary, String> {
    // Guard against concurrent scans: if a scan is already running, reject
    // so the frontend can show "scanning in progress" instead of stacking.
    if state.library_scanning.swap(true, Ordering::SeqCst) {
        return Err("扫描正在进行中".to_string());
    }
    // Mark dirty first so the saver thread knows to flush after we release
    // the lock — but we also call flush_now at the end for an immediate write.
    let result = tokio::task::spawn_blocking(move || {
        let root_path = PathBuf::from(&root);
        Library::scan_folder(&root_path)
    })
    .await
    .map_err(|e| format!("scan task panicked: {}", e))?;

    let summary = match result {
        Ok(lib) => {
            let summary = lib.summary();
            // Swap the new library in and arm the saver.
            {
                let mut library = state.library.lock();
                *library = lib;
            }
            state.library_saver.mark_dirty();
            state.library_saver.flush_now();
            summary
        }
        Err(e) => {
            state.library_scanning.store(false, Ordering::SeqCst);
            return Err(format!("扫描失败: {}", e));
        }
    };
    state.library_scanning.store(false, Ordering::SeqCst);
    Ok(summary)
}

/// Return the full library (without cover art). The frontend caches this in
/// memory and does client-side pagination / filtering / sorting.
#[tauri::command]
pub async fn library_get(state: State<'_, AppState>) -> Result<Library, String> {
    // Clone under the lock so we don't hold it across the await boundary.
    let lib = state.library.lock().clone();
    Ok(lib)
}

/// Status snapshot for the frontend: whether a scan is in progress, when the
/// last scan finished, and the current track count. Polled by the UI while a
/// scan runs.
#[tauri::command]
pub async fn library_get_status(state: State<'_, AppState>) -> Result<LibraryStatus, String> {
    let scanning = state.library_scanning.load(Ordering::SeqCst);
    let lib = state.library.lock();
    Ok(LibraryStatus {
        scanning,
        last_scan: lib.scanned_at,
        track_count: lib.tracks.len(),
    })
}

/// Wipe the entire library: clears tracks / albums / artists / genres and
/// resets `scanned_root` / `scanned_at`. The empty library is persisted to
/// `library.json` so the cleared state survives app restart. **Does not
/// touch physical audio files** — only the in-app metadata index is reset;
/// re-scanning the same folder will fully restore the library.
///
/// Rejects if a scan is currently in progress to avoid races between the
/// scan thread replacing the library and this command wiping it.
#[tauri::command]
pub async fn library_clear(state: State<'_, AppState>) -> Result<LibrarySummary, String> {
    if state.library_scanning.load(Ordering::SeqCst) {
        return Err("扫描正在进行中，无法清空".to_string());
    }
    let summary = {
        let mut library = state.library.lock();
        *library = Library::new();
        library.summary()
    };
    state.library_saver.mark_dirty();
    state.library_saver.flush_now();
    Ok(summary)
}

/// Cover-art data URL for a single track path. Used by the frontend's lazy
/// cover loader: the UI observes an album card entering the viewport and
/// calls this with the album's `cover_path`. Returns `None` if the file has
/// no embedded cover or fails to parse.
#[tauri::command]
pub async fn library_get_cover(path: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(&path);
        match tt_tags::read(&p) {
            Ok(meta) => Ok(meta.cover_art),
            Err(e) => {
                tracing::warn!("library_get_cover: read failed for {:?}: {}", p, e);
                Ok(None)
            }
        }
    })
    .await
    .map_err(|e| format!("cover task panicked: {}", e))?
}

/// Status payload for `library_get_status`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStatus {
    pub scanning: bool,
    pub last_scan: u64,
    pub track_count: usize,
}
