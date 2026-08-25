mod commands;
mod cookie_store;
mod hotkeys;
mod state;
mod tray;
mod window_state;

use state::AppState;
use std::sync::atomic::Ordering;
use tauri::{Manager, Emitter};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter("info")
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState::new())
        .setup(|app| {
            tray::setup_tray(app.handle())?;
            hotkeys::setup_hotkeys(app.handle())?;

            // 恢复并自动保存主窗口几何状态（尺寸 + 位置）。
            if let Some(main_win) = app.get_webview_window("main") {
                let restored = window_state::restore(&main_win);
                if restored {
                    tracing::info!("window_state: restored saved window geometry");
                }
                window_state::install_save(&main_win);
                // 主窗口配置为初始隐藏（visible:false）。在恢复几何后再显示，
                // 避免启动时先在默认居中位置闪现，再跳转到保存的位置。
                let _ = main_win.show();
            }

            // Event push thread: emit player state every ~50ms (20Hz).
            //
            // 说明：此前 P0-2 曾降为 100ms(10Hz) 以削减 IPC 负担，但频谱数据
            // 降到 10Hz 后柱子每 100ms 才跳变一次，视觉明显"慢/卡"。频谱是
            // 唯一需要高频的数据——前端 Spectrum 用 getState() 非订阅读取，
            // 频谱更新不会触发 React 重渲染，IPC 20Hz 成本可控（渲染层负担
            // 已由 Canvas 频谱、移除 backdrop-filter、封面阴影外移吸收）。
            // 故恢复 50ms，保证频谱与状态均响应流畅。
            //
            // Optimization: spectrum is downsampled from 256→64 bands before
            // serialization (frontend only renders 32 bars anyway), and is
            // omitted entirely when not playing. State-only fields are still
            // pushed every tick so position/volume stay responsive.
            let app_handle = app.handle().clone();
            let state_ref = app.state::<AppState>().player.clone();
            let lyrics_ref = app.state::<AppState>().lyrics.clone();
            let shutdown = app.state::<AppState>().shutdown.clone();

            // Track previous file to skip redundant metadata pushes.
            let mut prev_file: Option<String> = None;
            // Track metadata revision so asynchronously-read tags (which land
            // after the file-change tick) still get emitted to the frontend.
            let mut prev_meta_rev: u64 = 0;

            // A1: idle-push skip. While the player is Idle (no file loaded),
            // nothing meaningful changes except volume — so we skip the emit
            // when the state signature is unchanged, and fall back to a low-
            // rate heartbeat (HEARTBEAT_MS) so late listeners / edge states
            // still self-heal. This removes the previous always-on 20Hz idle
            // traffic (full payload + 64 zero spectrum bands every 50ms).
            let mut prev_signature: Option<(u8, u64, u64, u32, Option<String>, u64, bool, bool)> = None;
            let mut last_emit = std::time::Instant::now();
            const HEARTBEAT_MS: std::time::Duration = std::time::Duration::from_millis(2000);

            std::thread::spawn(move || {
                loop {
                    if shutdown.load(Ordering::SeqCst) {
                        tracing::info!("Event push thread shutting down");
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(50));
                    if shutdown.load(Ordering::SeqCst) {
                        tracing::info!("Event push thread shutting down");
                        break;
                    }
                    let player = state_ref.lock();
                    let st = player.state();
                    let state_code = st.code();
                    let pos = player.position_ms();
                    let dur = player.duration_ms();
                    let vol = (player.volume() * 100.0) as u32;
                    let cur_file = player.current_file().map(|p| p.to_string_lossy().to_string());
                    let meta_rev = player.metadata_rev();
                    let crossfade_pending = player.crossfade_is_pending();
                    // Include playback error details when present so the frontend
                    // can log them and auto-skip. The error is cleared when a
                    // new track starts (open_and_play_at calls clear_error).
                    let playback_error = player.last_error();

                    // Downsample spectrum: 256 → 64 bands (4:1 grouping).
                    // Frontend Spectrum.tsx only renders 32 bars via nonlinear
                    // sampling, so 64 is more than enough and cuts payload ~75%.
                    const SPECTRUM_OUT: usize = 64;
                    let mut spectrum_bands: Vec<f32> = Vec::new();
                    let mut spectrum_peak = 0.0_f32;
                    let is_playing = state_code == 2;
                    if is_playing {
                        if let Some(ref sp) = player.spectrum() {
                            spectrum_bands.reserve(SPECTRUM_OUT);
                            const GROUP: usize = 256 / SPECTRUM_OUT; // 4
                            for chunk in sp.bands.chunks(GROUP) {
                                let avg = chunk.iter().sum::<f32>() / chunk.len() as f32;
                                spectrum_bands.push(avg);
                            }
                            spectrum_peak = sp.peak;
                        }
                    }
                    // NOTE: no zero-fill here — the frontend Spectrum component
                    // zeroes its targets whenever state != Playing, and
                    // applyEventPayload keeps the last spectrum otherwise, so
                    // omitting the key entirely when not playing is safe and
                    // avoids 64 zero floats per tick on the wire.

                    let file_changed = cur_file != prev_file;
                    // Re-emit metadata if the file changed OR if asynchronously-
                    // read tags just landed (revision bumped since last tick).
                    let metadata_changed = meta_rev != prev_meta_rev;
                    prev_file = cur_file.clone();
                    prev_meta_rev = meta_rev;
                    // Clone metadata (which may carry a multi-MB base64 cover) only
                    // when it actually changed, instead of every 50 ms tick. This
                    // is the bulk of the lock hold time and was the real source of
                    // event-thread/command contention; the dsp_chain and crossfade
                    // fields already use their own fine-grained locks, so the outer
                    // lock now only guards transport ops (open/seek) briefly.
                    let meta = if file_changed || metadata_changed {
                        Some(player.metadata())
                    } else {
                        None
                    };
                    drop(player);

                    // A1: skip the emit while Idle and nothing state-relevant
                    // changed (e.g. only volume/position would matter, and those
                    // are part of the signature). Volume changes from the tray
                    // still get through because they alter the signature.
                    let signature = (
                        state_code,
                        pos,
                        dur,
                        vol,
                        cur_file.clone(),
                        meta_rev,
                        crossfade_pending,
                        playback_error.is_some(),
                    );
                    if state_code == 0 && Some(&signature) == prev_signature.as_ref()
                        && last_emit.elapsed() < HEARTBEAT_MS
                    {
                        continue;
                    }
                    prev_signature = Some(signature);
                    last_emit = std::time::Instant::now();

                    // Update lyrics timing in the same tick so the frontend
                    // doesn't need a separate 100ms invoke polling loop.
                    let lyrics_update = {
                        let mut engine = lyrics_ref.lock();
                        let u = engine.update(pos);
                        serde_json::json!({
                            "index": u.index,
                            "text": u.text,
                            "progress": u.progress,
                            "totalLines": u.total_lines,
                            "changed": u.changed,
                        })
                    };

                    let mut payload = serde_json::json!({
                        "state": state_code,
                        "positionMs": pos,
                        "durationMs": dur,
                        "volume": vol,
                        "currentFile": cur_file,
                        // Only embed full metadata when the file changes (it's
                        // large: includes base64 cover art) or when freshly-read
                        // tags arrive asynchronously. Otherwise omit.
                        "metadata": meta.as_ref(),
                        "crossfadePending": crossfade_pending,
                        "lyrics": lyrics_update,
                        // Playback error details (null when no error). Present
                        // on every tick while the error persists so the frontend
                        // can't miss it; cleared when a new track starts.
                        "error": playback_error.as_ref(),
                    });
                    // Spectrum is only meaningful while playing — omit it
                    // otherwise (the frontend decays its bars independently).
                    if is_playing {
                        payload["spectrum"] = serde_json::json!({
                            "bands": spectrum_bands,
                            "peak": spectrum_peak,
                        });
                    }

                    if let Err(e) = app_handle.emit("player-state-update", &payload) {
                        tracing::error!("emit player-state-update failed: {}", e);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::player::player_play,
            commands::player::player_pause,
            commands::player::player_stop,
            commands::player::player_toggle,
            commands::player::player_get_state,
            commands::player::player_seek,
            commands::player::player_set_volume,
            commands::player::eq_get_bands,
            commands::player::eq_set_band,
            commands::player::eq_get_preamp,
            commands::player::eq_set_preamp,
            commands::player::eq_reset,
            commands::player::surround_set_width,
            commands::player::surround_get_width,
            commands::player::crossfade_set_duration,
            commands::player::crossfade_get_duration,
            commands::player::crossfade_is_pending,
            commands::playlist::playlist_add_files,
            commands::playlist::playlist_get_items,
            commands::playlist::playlist_next,
            commands::playlist::playlist_prev,
            commands::playlist::playlist_play_index,
            commands::playlist::playlist_clear,
            commands::playlist::playlist_remove,
            commands::playlist::playlist_move_item,
            commands::playlist::playlist_add_folder,
            commands::playlist::playlist_get_play_mode,
            commands::playlist::playlist_set_play_mode,
            commands::playlist::playlist_list_meta,
            commands::playlist::playlist_create,
            commands::playlist::playlist_switch,
            commands::playlist::playlist_delete,
            commands::playlist::playlist_rename,
            commands::tags::tags_read,
            commands::tags::tags_write,
            commands::library::library_scan,
            commands::library::library_get,
            commands::library::library_get_cover,
            commands::library::library_get_status,
            commands::library::library_clear,
            commands::lyrics::lyrics_load,
            commands::lyrics::lyrics_search,
            commands::lyrics::lyrics_auto_load,
            commands::lyrics::lyrics_update,
            commands::lyrics::lyrics_get_lines,
            commands::lyrics::lyrics_clear,
            commands::lyrics::lyrics_get_metadata,
            commands::lyrics::lyrics_search_online,
            commands::lyrics::lyrics_load_online,
            commands::lyrics::lyrics_save_to_file,
            commands::lyrics::lyrics_set_cookie,
            commands::lyrics::lyrics_get_cookie,
            commands::lyrics::lyrics_has_cookie,
            commands::lyrics::lyrics_list_providers,
            commands::skin::skin_list,
            commands::skin::skin_get_current,
            commands::skin::skin_apply,
            commands::skin::skin_install,
            commands::skin::skin_get_dir,
            commands::skin::skin_delete,
            commands::skin::skin_open_dir,
            commands::theme::theme_get_mode,
            commands::theme::theme_set_mode,
            commands::desktop_lyrics::desktop_lyrics_get,
            commands::desktop_lyrics::desktop_lyrics_set,
            commands::desktop_lyrics::desktop_lyrics_reset,
            commands::desktop_lyrics::get_cursor_position,
            commands::file_props::file_get_properties,
            commands::fonts::fonts_scan,
            commands::fonts::fonts_add_source_dir,
            commands::fonts::fonts_remove_source_dir,
            commands::fonts::fonts_get_settings,
            commands::fonts::fonts_set_global,
            commands::fonts::fonts_set_lyrics,
            commands::fonts::fonts_reset,
            commands::fonts::fonts_load_base64,
        ])
        .build(tauri::generate_context!())
        .expect("error while building TTPlayer-Next")
        .run(|app_handle, event| {
            // Graceful shutdown: signal background threads to stop and flush any
            // pending debounced playlist writes before the process exits.
            if let tauri::RunEvent::Exit = event {
                let state = app_handle.state::<AppState>();
                state.shutdown.store(true, Ordering::SeqCst);
                state.playlist_saver.flush_now();
                state.library_saver.flush_now();
                // 退出兜底：确保最后一次窗口几何已持久化（与实时自动保存互补）。
                if let Some(main_win) = app_handle.get_webview_window("main") {
                    window_state::save_on_exit(&main_win);
                }
                tracing::info!("TTPlayer-Next exiting");
            }
        });
}
