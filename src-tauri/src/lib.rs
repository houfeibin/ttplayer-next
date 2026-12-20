mod commands;
mod cookie_store;
mod history;
mod hotkeys;
mod library_watch;
#[cfg(desktop)]
mod platform;
mod state;
mod tray;
mod window_state;

use state::AppState;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // lofty 对缺少 Xing/Info 帧的 MP3 逐条刷 "Using bitrate to estimate duration"
    // WARN（无害的估算提示），压到 error 级别，只保留真正的解析错误。
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::new("info,lofty=error"))
        .init();

    tauri::Builder::default()
        // Single-instance MUST be the first registered plugin (per its docs):
        // the callback runs when a second process launches, receiving its argv
        // so file-open requests can be forwarded to the primary instance.
        // 阶段 1.1: forward CLI file args to the primary instance, play the
        // first supported file, and raise the existing window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            tracing::info!("single-instance: second launch argv={:?}", argv);
            let paths: Vec<std::path::PathBuf> =
                argv.iter().skip(1).map(std::path::PathBuf::from).collect();
            if !paths.is_empty() {
                let state = app.state::<AppState>();
                if let Err(e) = commands::playlist::add_paths_internal(&state, paths, true) {
                    tracing::warn!("single-instance open failed: {}", e);
                }
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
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

            // 阶段 1.3: 任务栏缩略图播放按钮（仅 Windows；失败不影响启动）。
            #[cfg(windows)]
            platform::taskbar::install(app.handle());

            // 阶段 4.3: 媒体库目录自动监听 —— manage 使句柄存活整个应用
            // 生命周期（drop 会停止 watcher 线程）。
            app.manage(library_watch::start(app.handle().clone()));

            // 阶段 1.1: command-line open — files passed on the command line
            // (including double-click via the file association, which launches
            // the exe with the file path as argv[1]) are added to the active
            // playlist and the first one starts playing.
            {
                let cli_paths: Vec<std::path::PathBuf> = std::env::args()
                    .skip(1)
                    .map(std::path::PathBuf::from)
                    .collect();
                if !cli_paths.is_empty() {
                    tracing::info!("cli open: {:?}", cli_paths);
                    let state = app.state::<AppState>();
                    if let Err(e) = commands::playlist::add_paths_internal(&state, cli_paths, true)
                    {
                        tracing::warn!("cli open failed: {}", e);
                    }
                }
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
            // 阶段 1.3: 推送线程用副本来触发任务栏按钮图样刷新（经
            // run_on_main_thread 回主线程操作 STA COM 对象）。
            #[cfg(windows)]
            let app_for_thread = app_handle.clone();
            let state_ref = app.state::<AppState>().player.clone();
            let lyrics_ref = app.state::<AppState>().lyrics.clone();
            let shutdown = app.state::<AppState>().shutdown.clone();
            // 阶段 4.2: 播放历史 tracker + 存储（推送线程专用引用）。
            let history_tracker_ref = app.state::<AppState>().history_tracker.clone();
            let history_ref = app.state::<AppState>().history.clone();
            // 阶段 4.4: 示波器开关（scope_set_enabled 命令改写）。
            let scope_enabled = app.state::<AppState>().scope_enabled.clone();

            // 阶段 1.2: SMTC (System Media Transport Controls) — 专用线程持有
            // WinRT controls，此处只拿线程安全句柄。souvlaki 在 Windows 上需要
            // 主窗口 HWND（经 ISystemMediaTransportControlsInterop 绑定窗口）。
            #[cfg(windows)]
            let smtc: Option<platform::smtc::SmtcHandle> = {
                match app.get_webview_window("main") {
                    Some(win) => match win.hwnd() {
                        Ok(h) => platform::smtc::init(h.0 as isize, app_handle.clone()),
                        Err(e) => {
                            tracing::warn!("SMTC skipped (no hwnd): {}", e);
                            None
                        }
                    },
                    None => None,
                }
            };
            #[cfg(all(not(windows), desktop))]
            let smtc: Option<()> = None;
            #[cfg(all(not(windows), desktop))]
            let _ = &smtc;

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
            let mut prev_signature: Option<(
                u8,
                u64,
                u64,
                u32,
                Option<String>,
                u64,
                bool,
                bool,
                i32,
            )> = None;
            let mut last_emit = std::time::Instant::now();
            const HEARTBEAT_MS: std::time::Duration = std::time::Duration::from_millis(2000);

            std::thread::spawn(move || {
                // 阶段 1.2: SMTC 变化检测基线（255/u64::MAX 保证首 tick 必推）。
                #[cfg(windows)]
                let mut last_smtc_state: u8 = 255;
                #[cfg(windows)]
                let mut last_smtc_pos_sec: u64 = u64::MAX;
                #[cfg(windows)]
                let mut last_taskbar_state: u8 = 255;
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
                    let cur_file = player
                        .current_file()
                        .map(|p| p.to_string_lossy().to_string());
                    let meta_rev = player.metadata_rev();
                    let crossfade_pending = player.crossfade_is_pending();
                    // 阶段 2.2: balance echo for the settings slider.
                    let balance = player.balance();
                    // Include playback error details when present so the frontend
                    // can log them and auto-skip. The error is cleared when a
                    // new track starts (open_and_play_at calls clear_error).
                    let playback_error = player.last_error();
                    // 阶段 2.1: poll the device-error flag (device unplugged /
                    // stream failure) so we can fall back to the default device.
                    let device_failed = player.take_output_error();
                    // 阶段 4.4: 示波器开启且播放中 → 抓取 tap 句柄（在 player
                    // 锁内拿 Arc，快照在锁外做）。关闭时 payload 不含 scope。
                    let scope_tap = if state_code == 2 && scope_enabled.load(Ordering::SeqCst) {
                        player.scope()
                    } else {
                        None
                    };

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

                    // 阶段 4.2: 播放历史结算 —— 必须在 drop(player) 之后锁
                    // history/tracker（锁顺序 player → history）。换曲时返回
                    // 上一曲的结算条目（收听 ≥50% 才有），写入历史并标脏。
                    if let Some(entry) = history_tracker_ref.lock().observe(
                        cur_file.as_deref(),
                        pos,
                        dur,
                        meta.as_ref().map(|m| m.title.as_str()).unwrap_or(""),
                        meta.as_ref().map(|m| m.artist.as_str()).unwrap_or(""),
                    ) {
                        history_ref.lock().push(entry);
                    }

                    // 阶段 2.1: the current output device failed (e.g. USB
                    // headset unplugged) — switch back to the system default
                    // and tell the frontend to show a toast.
                    if device_failed {
                        tracing::warn!("output device failed; falling back to default");
                        let _ = state_ref.lock().set_output_device("");
                        let _ = app_handle.emit("output-device-fallback", ());
                    }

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
                        (balance * 100.0) as i32,
                    );
                    if state_code == 0
                        && Some(&signature) == prev_signature.as_ref()
                        && last_emit.elapsed() < HEARTBEAT_MS
                    {
                        continue;
                    }
                    prev_signature = Some(signature);
                    last_emit = std::time::Instant::now();

                    // 阶段 1.2: SMTC 更新 —— 元数据随换曲/标签落库推送；状态码
                    // 变化立即推送；播放中位置按秒粒度推送（天然 ≥1s 节流）。
                    // Idle 跳过的 tick 不会到达这里，此时 SMTC 无需更新。
                    #[cfg(windows)]
                    if let Some(ref smtc_handle) = smtc {
                        if let Some(ref m) = meta {
                            smtc_handle.send(platform::smtc::SmtcUpdate::Meta {
                                title: m.title.clone(),
                                artist: m.artist.clone(),
                                album: m.album.clone(),
                                duration_ms: dur,
                                cover_art: m.cover_art.clone(),
                            });
                        }
                        let pos_sec = pos / 1000;
                        if state_code != last_smtc_state || pos_sec != last_smtc_pos_sec {
                            last_smtc_state = state_code;
                            last_smtc_pos_sec = pos_sec;
                            let update = match state_code {
                                2 => platform::smtc::SmtcUpdate::Playback {
                                    playing: true,
                                    position_ms: pos,
                                    duration_ms: dur,
                                },
                                3 => platform::smtc::SmtcUpdate::Playback {
                                    playing: false,
                                    position_ms: pos,
                                    duration_ms: dur,
                                },
                                _ => platform::smtc::SmtcUpdate::Stopped,
                            };
                            smtc_handle.send(update);
                        }
                        // 阶段 1.3: 播放/暂停切换 → 任务栏按钮图标交换。
                        if state_code != last_taskbar_state {
                            last_taskbar_state = state_code;
                            platform::taskbar::update_play_state(&app_for_thread, state_code == 2);
                        }
                    }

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
                            // 阶段 3.1: echo the user offset so the UI (and a
                            // future reset button) can display it.
                            "offsetMs": engine.user_offset(),
                        })
                    };

                    let mut payload = serde_json::json!({
                        "state": state_code,
                        "positionMs": pos,
                        "durationMs": dur,
                        "volume": vol,
                        "balance": balance,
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
                    // 阶段 4.4: 示波器 128 点快照（仅开关开启且播放中附加；
                    // 快照锁的是 tap 自身的 Mutex，不在 player 锁内）。
                    if let Some(tap) = scope_tap {
                        payload["scope"] = serde_json::json!(tap.snapshot(128));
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
            commands::player::balance_set,
            commands::player::balance_get,
            commands::player::player_get_output_devices,
            commands::player::player_set_output_device,
            commands::player::player_get_current_output_device,
            commands::player::eq_get_bands,
            commands::player::eq_set_band,
            commands::player::eq_get_preamp,
            commands::player::eq_set_preamp,
            commands::player::eq_reset,
            commands::player::eq_save_profile,
            commands::player::eq_list_profiles,
            commands::player::eq_load_profile,
            commands::player::eq_delete_profile,
            commands::player::scope_set_enabled,
            commands::player::scope_get_enabled,
            history::history_get_recent,
            history::history_clear,
            library_watch::library_watch_get_enabled,
            library_watch::library_watch_set_enabled,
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
            commands::lyrics::lyrics_set_offset,
            commands::lyrics::lyrics_get_offset,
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
