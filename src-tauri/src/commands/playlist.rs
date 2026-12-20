use std::path::{Path, PathBuf};
use tauri::State;

use crate::state::AppState;

/// Open a playlist item for playback (阶段 2.4): CUE sub-tracks play from the
/// underlying audio file at the sheet-defined boundaries; plain items open
/// their own path.
fn open_playlist_item(
    player: &mut tt_core::player::AudioPipeline,
    item: &tt_common::TrackInfo,
) -> Result<(), anyhow::Error> {
    match &item.cue {
        Some(c) => player.open_and_play_track(Path::new(&c.file), c.start_ms, c.end_ms),
        None => player.open_and_play(Path::new(&item.path)),
    }
}

/// Extensions accepted when opening files from the command line, the OS file
/// association, or a second-instance forward (阶段 1.1). Mirrors the formats
/// the player can actually decode (`tt-playlist` AUDIO_EXTS) plus CUE sheets.
/// NOTE: `.m3u8` is intentionally absent — the player has no M3U8 parser yet.
pub const OPEN_EXTS: &[&str] = &[
    "flac", "mp3", "wav", "ape", "tak", "ogg", "opus", "m4a", "aac", "alac", "wma", "mpc", "ac3",
    "dts", "eac3", "mod", "xm", "s3m", "it", "cue",
];

fn is_supported(p: &Path) -> bool {
    p.is_file()
        && p.extension()
            .and_then(|e| e.to_str())
            .map(|e| OPEN_EXTS.contains(&e.to_lowercase().as_str()))
            .unwrap_or(false)
}

/// Shared internal helper (阶段 1.1): add paths to the active playlist and,
/// when `play_now` is set, jump `current_index` to the first requested file
/// (existing entry or newly added) and start playback. Used by
/// `playlist_add_files` (play_now = false) and by the CLI / file-association /
/// single-instance open path (play_now = true).
///
/// Lock order: playlist → player (consistent with all other commands).
pub fn add_paths_internal(
    state: &AppState,
    paths: Vec<PathBuf>,
    play_now: bool,
) -> Result<usize, String> {
    let supported: Vec<PathBuf> = paths.into_iter().filter(|p| is_supported(p)).collect();
    if supported.is_empty() {
        return Ok(0);
    }

    let play_item = {
        let mut playlist = state.playlist.lock();
        playlist.active_mut().add_files(&supported);
        state.playlist_saver.mark_dirty();
        if !play_now {
            None
        } else {
            // Prefer the exact first requested path whether it was already in
            // the list (deduped by add_files) or just appended. CUE-expanded
            // sub-tracks carry a `#<n>` fragment on their path, so prefix-match
            // the cue sheet itself.
            let idx = playlist.active().items.iter().position(|t| {
                let tp = PathBuf::from(&t.path);
                supported
                    .iter()
                    .any(|p| p == &tp || t.path.starts_with(&format!("{}#", p.to_string_lossy())))
            });
            match idx {
                Some(i) => {
                    playlist.active_mut().current_index = i;
                    playlist.active().items.get(i).cloned()
                }
                None => None,
            }
        }
    };

    if let Some(item) = play_item {
        let mut player = state.player.lock();
        open_playlist_item(&mut player, &item).map_err(|e| e.to_string())?;
    }

    let playlist = state.playlist.lock();
    Ok(playlist.active().len())
}

/// Add files to playlist
#[tauri::command]
pub async fn playlist_add_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<usize, String> {
    let pbs: Vec<PathBuf> = paths.iter().map(PathBuf::from).collect();
    add_paths_internal(&state, pbs, false)
}

/// Get playlist items
#[tauri::command]
pub async fn playlist_get_items(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let playlist = state.playlist.lock();
    let items: Vec<_> = playlist
        .active()
        .items
        .iter()
        .map(|item| {
            serde_json::json!({
                "path": item.path,
                "format": format!("{:?}", item.format),
                // 阶段 2.4: display name — cue sub-tracks show the sheet title
                // instead of "xxx.cue#N".
                "name": item.cue.as_ref().map(|c| c.title.clone()).filter(|s| !s.is_empty()),
                "durationMs": if item.duration_ms > 0 { Some(item.duration_ms) } else { None },
            })
        })
        .collect();
    Ok(serde_json::json!({ "items": items, "currentIndex": playlist.active().current_index }))
}

/// Play next track
#[tauri::command]
pub async fn playlist_next(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let next_item = {
        let mut playlist = state.playlist.lock();
        let p = playlist.active_mut().next().map(|s| s.to_string());
        state.playlist_saver.mark_dirty();
        p
    };

    if let Some(ref path) = next_item {
        let mut player = state.player.lock();
        // 阶段 2.4: look up the item (may be a CUE sub-track) and play it via
        // the cue-aware helper; fall back to the plain path on lookup miss.
        let item = {
            let playlist = state.playlist.lock();
            playlist
                .active()
                .items
                .iter()
                .find(|it| &it.path == path)
                .cloned()
        };
        match item {
            Some(item) => open_playlist_item(&mut player, &item).map_err(|e| e.to_string())?,
            None => player
                .open_and_play(Path::new(path))
                .map_err(|e| e.to_string())?,
        }
    }

    Ok(next_item)
}

/// Play previous track
#[tauri::command]
pub async fn playlist_prev(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let prev_path = {
        let mut playlist = state.playlist.lock();
        let p = playlist.active_mut().prev().map(|s| s.to_string());
        state.playlist_saver.mark_dirty();
        p
    };

    if let Some(ref path) = prev_path {
        let mut player = state.player.lock();
        // 阶段 2.4: cue-aware playback (same as playlist_next).
        let item = {
            let playlist = state.playlist.lock();
            playlist
                .active()
                .items
                .iter()
                .find(|it| &it.path == path)
                .cloned()
        };
        match item {
            Some(item) => open_playlist_item(&mut player, &item).map_err(|e| e.to_string())?,
            None => player
                .open_and_play(Path::new(path))
                .map_err(|e| e.to_string())?,
        }
    }

    Ok(prev_path)
}

/// Play track at specific index
#[tauri::command]
pub async fn playlist_play_index(state: State<'_, AppState>, index: usize) -> Result<(), String> {
    let item = {
        let mut playlist = state.playlist.lock();
        playlist.active_mut().current_index = index;
        let it = playlist.active().items.get(index).cloned();
        state.playlist_saver.mark_dirty();
        it
    };

    if let Some(item) = item {
        let mut player = state.player.lock();
        open_playlist_item(&mut player, &item).map_err(|e| e.to_string())?;
    }

    Ok(())
}

/// Clear playlist
#[tauri::command]
pub async fn playlist_clear(state: State<'_, AppState>) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.active_mut().clear();
    state.playlist_saver.mark_dirty();
    Ok(())
}

/// Remove track
#[tauri::command]
pub async fn playlist_remove(state: State<'_, AppState>, index: usize) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.active_mut().remove(index);
    state.playlist_saver.mark_dirty();
    Ok(())
}

/// Move a track within the playlist (reorder).
/// `from` and `to` are zero-based indices.
#[tauri::command]
pub async fn playlist_move_item(
    state: State<'_, AppState>,
    from: usize,
    to: usize,
) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.active_mut().move_item(from, to);
    state.playlist_saver.mark_dirty();
    Ok(())
}

/// Recursively scan a folder for audio files and add them to the playlist.
/// Returns the number of files added.
#[tauri::command]
pub async fn playlist_add_folder(
    state: State<'_, AppState>,
    folder: String,
) -> Result<usize, String> {
    let dir = PathBuf::from(&folder);
    if !dir.is_dir() {
        return Err(format!("Not a directory: {}", folder));
    }
    let mut playlist = state.playlist.lock();
    let count = playlist.active_mut().add_folder(&dir);
    state.playlist_saver.mark_dirty();
    Ok(count)
}

/// Get the current play mode of the active playlist.
///
/// Returns the serde-serialized snake_case form (e.g. `"loop_one"`) so it
/// matches the frontend `PlayMode` union exactly. The previous
/// `format!("{:?}", ...).to_lowercase()` produced `"loopone"` for `LoopOne`,
/// which mismatched the frontend's `'loop_one'` literal and broke the
/// dropdown's selected-value binding after restart.
#[tauri::command]
pub async fn playlist_get_play_mode(state: State<'_, AppState>) -> Result<String, String> {
    let playlist = state.playlist.lock();
    serde_json::to_string(&playlist.active().play_mode)
        .map(|s| s.trim_matches('"').to_string())
        .map_err(|e| e.to_string())
}

/// Set the play mode of the active playlist.
#[tauri::command]
pub async fn playlist_set_play_mode(
    state: State<'_, AppState>,
    mode: String,
) -> Result<(), String> {
    let mode = match mode.to_lowercase().as_str() {
        "single" => tt_common::PlayMode::Single,
        "sequential" => tt_common::PlayMode::Sequential,
        "loop" => tt_common::PlayMode::Loop,
        "loop_one" | "loopone" => tt_common::PlayMode::LoopOne,
        "random" => tt_common::PlayMode::Random,
        other => return Err(format!("Unknown play mode: {}", other)),
    };
    let mut playlist = state.playlist.lock();
    playlist.active_mut().set_play_mode(mode);
    state.playlist_saver.mark_dirty();
    Ok(())
}

/// List metadata for all playlists plus the active index. Used by the
/// frontend tab bar to render playlist tabs without pulling the full item
/// list for each one.
#[tauri::command]
pub async fn playlist_list_meta(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let playlist = state.playlist.lock();
    let (metas, active) = playlist.list_meta();
    serde_json::to_value((metas, active)).map_err(|e| e.to_string())
}

/// Create a new empty playlist and switch to it. Returns the new playlist's
/// index.
#[tauri::command]
pub async fn playlist_create(state: State<'_, AppState>, name: String) -> Result<usize, String> {
    let mut playlist = state.playlist.lock();
    let idx = playlist.create(&name);
    state.playlist_saver.mark_dirty();
    Ok(idx)
}

/// Switch the active playlist to `index`.
#[tauri::command]
pub async fn playlist_switch(state: State<'_, AppState>, index: usize) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.switch(index)?;
    state.playlist_saver.mark_dirty();
    Ok(())
}

/// Delete the playlist at `index`. Returns the new active index (the active
/// playlist may change if the deleted one was active).
#[tauri::command]
pub async fn playlist_delete(state: State<'_, AppState>, index: usize) -> Result<usize, String> {
    let mut playlist = state.playlist.lock();
    let new_active = playlist.delete(index)?;
    state.playlist_saver.mark_dirty();
    Ok(new_active)
}

/// Rename the playlist at `index`.
#[tauri::command]
pub async fn playlist_rename(
    state: State<'_, AppState>,
    index: usize,
    name: String,
) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.rename(index, &name)?;
    state.playlist_saver.mark_dirty();
    Ok(())
}
