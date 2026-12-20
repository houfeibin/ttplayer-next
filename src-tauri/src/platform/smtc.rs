//! System Media Transport Controls (SMTC) integration — 阶段 1.2.
//!
//! Windows 10/11 的系统媒体浮窗 / 媒体键 / 蓝牙耳机按键控制。通过 souvlaki
//! 提供 WinRT SMTC 绑定。
//!
//! # 线程模型（关键约束）
//!
//! WinRT 对象具有 apartment 亲和性：`MediaControls` 的创建、使用与销毁必须
//! 在同一线程（专用 "smtc" 线程）。其它线程（事件推送线程、Tauri 命令线程）
//! 一律通过 `SmtcHandle::send` 经 mpsc channel 投递更新，绝不直接触碰 controls。
//!
//! # 更新策略（对应改造文档 1.2）
//!
//! - 元数据 / 封面：仅在换曲或标签异步读取完成时推送（事件推送线程的
//!   `file_changed || metadata_changed` 分支），封面 base64 解码为临时文件
//!   以 `file://` URL 传给 SMTC；
//! - 播放状态：状态码变化立即推送；
//! - 时间轴：播放中位置秒数变化时推送（天然 ≥1s 节流，满足文档 ≥1s 间隔
//!   要求）；seek 后位置立即跳变，也会在下一个 tick 推送。

use std::path::PathBuf;
use std::sync::mpsc::{Sender, channel};
use std::time::Duration;

use tauri::{AppHandle, Manager};

/// Updates pushed from the event thread to the SMTC thread.
pub enum SmtcUpdate {
    /// Track metadata changed (new file or async tags landed).
    Meta {
        title: String,
        artist: String,
        album: String,
        duration_ms: u64,
        /// Raw JPEG/PNG bytes, base64 encoded (as stored in `SongMetadata`).
        cover_art: Option<String>,
    },
    /// Playback state / position changed.
    Playback {
        playing: bool,
        position_ms: u64,
        duration_ms: u64,
    },
    /// Player is idle / stopped — clear the SMTC surface.
    Stopped,
}

/// Thread-safe handle held by the event push thread.
pub struct SmtcHandle {
    tx: Sender<SmtcUpdate>,
}

impl SmtcHandle {
    pub fn send(&self, update: SmtcUpdate) {
        // Best-effort: a dead SMTC thread must never affect playback.
        let _ = self.tx.send(update);
    }
}

/// Create the SMTC thread and return a handle for the event push thread.
///
/// `hwnd` is the main window handle (required by souvlaki on Windows:
/// SMTC attaches to the window via `ISystemMediaTransportControlsInterop`).
/// `app` is used to dispatch control events (play/pause/next/...).
pub fn init(hwnd: isize, app: AppHandle) -> Option<SmtcHandle> {
    let (tx, rx) = channel::<SmtcUpdate>();

    let spawned = std::thread::Builder::new()
        .name("smtc".into())
        .spawn(move || run_smtc_thread(hwnd, app, rx));
    match spawned {
        Ok(_) => Some(SmtcHandle { tx }),
        Err(e) => {
            tracing::warn!("failed to spawn smtc thread: {}", e);
            None
        }
    }
}

#[cfg(windows)]
fn run_smtc_thread(hwnd: isize, app: AppHandle, rx: std::sync::mpsc::Receiver<SmtcUpdate>) {
    use souvlaki::{MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};

    let config = PlatformConfig {
        dbus_name: "ttplayer_next",
        display_name: "TTPlayer-Next",
        hwnd: Some(hwnd as *mut std::ffi::c_void),
    };
    let mut controls = match MediaControls::new(config) {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!("SMTC init failed (media keys disabled): {:?}", e);
            // Drain the channel so senders never block; keep the app alive.
            for _ in rx.iter() {}
            return;
        }
    };

    if let Err(e) = controls.attach(move |event| handle_control_event(&app, event)) {
        tracing::warn!("SMTC attach failed: {:?}", e);
    }

    let cover_path: PathBuf = std::env::temp_dir().join("ttplayer-next-cover.jpg");
    tracing::info!("SMTC initialized");

    for update in rx.iter() {
        let result = match update {
            SmtcUpdate::Meta {
                title,
                artist,
                album,
                duration_ms,
                cover_art,
            } => {
                // Decode cover to a temp file so SMTC can display artwork.
                let cover_url = cover_art.and_then(|b64| {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD
                        .decode(b64.as_bytes())
                        .ok()
                        .and_then(|bytes| std::fs::write(&cover_path, bytes).ok())
                        .map(|_| {
                            format!(
                                "file:///{}",
                                cover_path.to_string_lossy().replace('\\', "/")
                            )
                        })
                });
                // souvlaki 0.7's MediaMetadata borrows (&'a str); the locals
                // outlive the set_metadata call, so borrowing is sound.
                controls.set_metadata(MediaMetadata {
                    title: Some(title.as_str()),
                    artist: Some(artist.as_str()),
                    album: Some(album.as_str()),
                    duration: (duration_ms > 0).then(|| Duration::from_millis(duration_ms)),
                    cover_url: cover_url.as_deref(),
                })
            }
            SmtcUpdate::Playback {
                playing,
                position_ms,
                duration_ms,
            } => {
                let progress = (duration_ms > 0 && position_ms <= duration_ms)
                    .then(|| MediaPosition(Duration::from_millis(position_ms)));
                let playback = if playing {
                    MediaPlayback::Playing { progress }
                } else {
                    MediaPlayback::Paused { progress }
                };
                controls.set_playback(playback)
            }
            SmtcUpdate::Stopped => controls.set_playback(MediaPlayback::Stopped),
        };
        if let Err(e) = result {
            tracing::warn!("SMTC update failed: {:?}", e);
        }
    }
}

/// Non-Windows stub: no SMTC, events channel is drained and discarded.
#[cfg(not(windows))]
fn run_smtc_thread(_hwnd: isize, _app: AppHandle, rx: std::sync::mpsc::Receiver<SmtcUpdate>) {
    for _ in rx.iter() {}
}

/// Map an OS media-control event to player operations.
///
/// Event handlers replicate the logic of the corresponding Tauri commands
/// (the commands themselves are `async` wrappers over the same sync ops and
/// cannot be awaited from this callback). Lock order: playlist → player.
#[cfg(windows)]
fn handle_control_event(app: &AppHandle, event: souvlaki::MediaControlEvent) {
    use souvlaki::{MediaControlEvent as E, SeekDirection};
    let state = app.state::<crate::state::AppState>();

    match event {
        E::Play => {
            let mut player = state.player.lock();
            if player.state() == tt_common::PlaybackState::Paused {
                player.resume();
            }
        }
        E::Pause => {
            state.player.lock().pause();
        }
        E::Toggle => {
            let mut player = state.player.lock();
            match player.state() {
                tt_common::PlaybackState::Playing => player.pause(),
                tt_common::PlaybackState::Paused => player.resume(),
                _ => {}
            }
        }
        E::Stop => {
            state.player.lock().stop();
        }
        E::Next => play_adjacent(&state, true),
        E::Previous => play_adjacent(&state, false),
        E::SetPosition(pos) => {
            let ms = pos.0.as_millis() as u64;
            if let Err(e) = state.player.lock().seek(ms) {
                tracing::warn!("SMTC seek failed: {}", e);
            }
        }
        E::Seek(dir) => seek_relative(&state, dir == SeekDirection::Forward, 5_000),
        E::SeekBy(dir, d) => {
            seek_relative(&state, dir == SeekDirection::Forward, d.as_millis() as u64)
        }
        E::SetVolume(v) => {
            state.player.lock().set_volume(v.clamp(0.0, 1.0) as f32);
        }
        E::Raise => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
        E::Quit => {
            tracing::info!("SMTC quit event");
            app.exit(0);
        }
        E::OpenUri(_) => {
            // 本地播放器：URL 流播放不在本期范围（文档非目标）。
            tracing::info!("SMTC OpenUri ignored (no stream support)");
        }
    }
}

/// Switch to next/previous track (mirrors `playlist_next` / `playlist_prev`).
#[cfg(windows)]
fn play_adjacent(state: &tauri::State<'_, crate::state::AppState>, forward: bool) {
    let next_path = {
        let mut playlist = state.playlist.lock();
        let p = if forward {
            playlist.active_mut().next()
        } else {
            playlist.active_mut().prev()
        }
        .map(|s| s.to_string());
        state.playlist_saver.mark_dirty();
        p
    };
    if let Some(path) = next_path {
        let mut player = state.player.lock();
        if let Err(e) = player.open_and_play(std::path::Path::new(&path)) {
            tracing::warn!("SMTC track switch failed: {}", e);
        }
    }
}

/// Relative seek clamped to [0, duration] (SMTC Seek/SeekBy).
#[cfg(windows)]
fn seek_relative(state: &tauri::State<'_, crate::state::AppState>, forward: bool, delta_ms: u64) {
    let mut player = state.player.lock();
    let dur = player.duration_ms();
    let cur = player.position_ms();
    let target = if forward {
        (cur + delta_ms).min(dur)
    } else {
        cur.saturating_sub(delta_ms)
    };
    if let Err(e) = player.seek(target) {
        tracing::warn!("SMTC relative seek failed: {}", e);
    }
}
