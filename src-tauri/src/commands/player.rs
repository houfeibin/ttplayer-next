use std::path::PathBuf;
use tauri::State;

use crate::state::AppState;

/// Play a file (or toggle play/pause if already loaded)
#[tauri::command]
pub async fn player_play(state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let mut player = state.player.lock();

    if let Some(path) = path {
        let pb = PathBuf::from(&path);
        player.open_and_play(&pb).map_err(|e| e.to_string())?;
    } else if player.state() == tt_common::PlaybackState::Paused {
        player.resume();
    }

    Ok(())
}

/// Pause playback
#[tauri::command]
pub async fn player_pause(state: State<'_, AppState>) -> Result<(), String> {
    state.player.lock().pause();
    Ok(())
}

/// Stop playback
#[tauri::command]
pub async fn player_stop(state: State<'_, AppState>) -> Result<(), String> {
    state.player.lock().stop();
    Ok(())
}

/// Toggle play/pause
#[tauri::command]
pub async fn player_toggle(state: State<'_, AppState>) -> Result<(), String> {
    let mut player = state.player.lock();
    match player.state() {
        tt_common::PlaybackState::Playing => player.pause(),
        tt_common::PlaybackState::Paused => player.resume(),
        _ => {}
    }
    Ok(())
}

/// Get current playback state (includes spectrum data)
#[tauri::command]
pub async fn player_get_state(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let player = state.player.lock();
    let mut state_json = serde_json::json!({
        "state": player.state().code(),
        "positionMs": player.position_ms(),
        "durationMs": player.duration_ms(),
        "sampleRate": player.sample_rate(),
        "channels": player.channels(),
        "volume": (player.volume() * 100.0) as u32,
        "currentFile": player.current_file().map(|p| p.to_string_lossy().to_string()),
        "metadata": player.metadata(),
        "crossfadePending": player.crossfade_is_pending(),
        "crossfadeActive": false,
        "spectrum": {
            "bands": [],
            "peak": 0.0_f32
        },
    });
    // Attach latest spectrum frame if available
    if let Some(ref spectrum) = player.spectrum() {
        let bands: Vec<f32> = spectrum.bands.iter().copied().take(256).collect();
        state_json["spectrum"] = serde_json::json!({
            "bands": bands,
            "peak": spectrum.peak,
        });
    }
    Ok(state_json)
}

/// Seek to position (milliseconds)
#[tauri::command]
pub async fn player_seek(state: State<'_, AppState>, position_ms: u64) -> Result<(), String> {
    state
        .player
        .lock()
        .seek(position_ms)
        .map_err(|e| e.to_string())
}

/// Set volume (0-100)
#[tauri::command]
pub async fn player_set_volume(state: State<'_, AppState>, volume: u8) -> Result<(), String> {
    let player = state.player.lock();
    player.set_volume(volume as f32 / 100.0);
    Ok(())
}

// ――― Balance commands (阶段 2.2) ―――

/// Set balance: -1.0 = full left, 0.0 = center, +1.0 = full right.
#[tauri::command]
pub async fn balance_set(state: State<'_, AppState>, pan: f32) -> Result<(), String> {
    state.player.lock().set_balance(pan.clamp(-1.0, 1.0));
    Ok(())
}

/// Get the current balance (-1.0 .. +1.0).
#[tauri::command]
pub async fn balance_get(state: State<'_, AppState>) -> Result<f32, String> {
    Ok(state.player.lock().balance())
}

// ――― Output device commands (阶段 2.1) ―――

/// List available output device names.
#[tauri::command]
pub async fn player_get_output_devices() -> Result<Vec<String>, String> {
    Ok(tt_core::player::AudioPipeline::list_output_devices())
}

/// Switch the output device at runtime ("" = system default). Seamless while
/// playing (the ring buffer is preserved across the swap).
#[tauri::command]
pub async fn player_set_output_device(
    state: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    state
        .player
        .lock()
        .set_output_device(&name)
        .map_err(|e| e.to_string())
}

/// Name of the device the current output is bound to ("" = system default).
#[tauri::command]
pub async fn player_get_current_output_device(
    state: State<'_, AppState>,
) -> Result<String, String> {
    Ok(state.player.lock().active_output_device())
}

// ――― EQ commands ―――

/// Get EQ band gains (dB) — returns [f64; 10]
#[tauri::command]
pub async fn eq_get_bands(state: State<'_, AppState>) -> Result<Vec<f64>, String> {
    let player = state.player.lock();
    Ok(player.eq_bands().to_vec())
}

/// Set one EQ band gain (0..9, dB -12..+12)
#[tauri::command]
pub async fn eq_set_band(
    state: State<'_, AppState>,
    band: usize,
    gain_db: f64,
) -> Result<(), String> {
    let player = state.player.lock();
    player.set_eq_band(band, gain_db);
    Ok(())
}

/// Get EQ preamp (dB)
#[tauri::command]
pub async fn eq_get_preamp(state: State<'_, AppState>) -> Result<f64, String> {
    let player = state.player.lock();
    Ok(player.eq_preamp())
}

/// Set EQ preamp (dB)
#[tauri::command]
pub async fn eq_set_preamp(state: State<'_, AppState>, gain_db: f64) -> Result<(), String> {
    let player = state.player.lock();
    player.set_eq_preamp(gain_db);
    Ok(())
}

/// Reset EQ to flat
#[tauri::command]
pub async fn eq_reset(state: State<'_, AppState>) -> Result<(), String> {
    let player = state.player.lock();
    player.eq_reset();
    Ok(())
}

// ――― Surround commands ―――

/// Set surround width (0-10 scale, 0=off, 8=default)
#[tauri::command]
pub async fn surround_set_width(state: State<'_, AppState>, width: u8) -> Result<(), String> {
    state.player.lock().set_surround_width(width);
    Ok(())
}

/// Get surround width (0-10)
#[tauri::command]
pub async fn surround_get_width(state: State<'_, AppState>) -> Result<u8, String> {
    Ok(state.player.lock().surround_width())
}

// ――― Crossfade commands ―――

/// Set crossfade duration in ms (0 to disable)
#[tauri::command]
pub async fn crossfade_set_duration(
    state: State<'_, AppState>,
    duration_ms: u64,
) -> Result<(), String> {
    state.player.lock().set_crossfade_duration_ms(duration_ms);
    Ok(())
}

/// Get crossfade duration in ms
#[tauri::command]
pub async fn crossfade_get_duration(state: State<'_, AppState>) -> Result<u64, String> {
    Ok(state.player.lock().crossfade_duration_ms())
}

/// Check if crossfade is pending (decode thread reached crossfade window)
#[tauri::command]
pub async fn crossfade_is_pending(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.player.lock().crossfade_is_pending())
}

// ――― EQ profile commands (阶段 4.1) ―――

/// Max number of user-saved EQ profiles kept on disk.
const EQ_PROFILES_MAX: usize = 50;
/// Max profile name length (chars) — guards against pathological input.
const EQ_PROFILE_NAME_MAX: usize = 64;

fn eq_profiles_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ttplayer-next")
        .join("eq_profiles.json")
}

/// Load profiles from disk (empty file/default when missing or corrupt).
fn eq_profiles_load() -> Vec<tt_common::EqProfile> {
    let path = eq_profiles_path();
    match std::fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str::<tt_common::EqProfileFile>(&content)
            .map(|f| f.profiles)
            .unwrap_or_else(|e| {
                tracing::warn!("eq_profiles.json corrupt, ignoring: {}", e);
                Vec::new()
            }),
        Err(_) => Vec::new(),
    }
}

/// Persist profiles atomically (tmp + rename, mirrors playlist save).
fn eq_profiles_store(profiles: &[tt_common::EqProfile]) -> Result<(), String> {
    let path = eq_profiles_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let file = tt_common::EqProfileFile {
        profiles: profiles.to_vec(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    // rename fails if dest exists on Windows — remove first (worst case we
    // lose the old file, but the new one is already fully written to tmp).
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// Save the current EQ state as a named profile (upsert by name).
#[tauri::command]
pub async fn eq_save_profile(state: State<'_, AppState>, name: String) -> Result<(), String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("配置名称不能为空".into());
    }
    if name.chars().count() > EQ_PROFILE_NAME_MAX {
        return Err("配置名称过长".into());
    }
    // Snapshot the live EQ from the player (lock order: player only).
    let (bands, preamp) = {
        let player = state.player.lock();
        (player.eq_bands().to_vec(), player.eq_preamp())
    };
    let mut profiles = eq_profiles_load();
    match profiles.iter_mut().find(|p| p.name == name) {
        Some(p) => {
            p.bands = bands;
            p.preamp = preamp;
        }
        None => {
            if profiles.len() >= EQ_PROFILES_MAX {
                return Err(format!("最多保存 {} 个配置", EQ_PROFILES_MAX));
            }
            profiles.push(tt_common::EqProfile {
                name,
                bands,
                preamp,
            });
        }
    }
    eq_profiles_store(&profiles)
}

/// List user-saved EQ profiles.
#[tauri::command]
pub async fn eq_list_profiles() -> Result<Vec<tt_common::EqProfile>, String> {
    Ok(eq_profiles_load())
}

/// Apply a saved profile to the live EQ.
#[tauri::command]
pub async fn eq_load_profile(state: State<'_, AppState>, name: String) -> Result<(), String> {
    let profiles = eq_profiles_load();
    let profile = profiles
        .into_iter()
        .find(|p| p.name == name)
        .ok_or_else(|| format!("配置不存在: {}", name))?;
    let player = state.player.lock();
    player.set_eq_preamp(profile.preamp);
    for (i, gain) in profile.bands.iter().enumerate().take(10) {
        player.set_eq_band(i, *gain);
    }
    Ok(())
}

/// Delete a saved profile by name.
#[tauri::command]
pub async fn eq_delete_profile(name: String) -> Result<(), String> {
    let mut profiles = eq_profiles_load();
    let before = profiles.len();
    profiles.retain(|p| p.name != name);
    if profiles.len() == before {
        return Err(format!("配置不存在: {}", name));
    }
    eq_profiles_store(&profiles)
}

// ――― Scope visualization commands (阶段 4.4) ―――

/// Enable/disable the oscilloscope: when on (and playing), the event push
/// payload carries `scope: f32[128]`. Off (default) omits the field entirely.
#[tauri::command]
pub async fn scope_set_enabled(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state
        .scope_enabled
        .store(enabled, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Get the oscilloscope enabled flag.
#[tauri::command]
pub async fn scope_get_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state
        .scope_enabled
        .load(std::sync::atomic::Ordering::SeqCst))
}
