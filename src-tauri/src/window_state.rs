//! 主窗口几何状态（尺寸 + 位置）的持久化与恢复。
//!
//! 实现要点：
//! - **跨平台**：通过 `dirs::config_dir()` 定位用户配置目录（Windows
//!   `%APPDATA%`、macOS `~/Library/Application Support`、Linux `~/.config`），
//!   与 `desktop_lyrics_settings.json` 同目录，风格一致。
//! - **原子性**：先将 JSON 写入同目录临时文件，再 `fs::rename` 覆盖目标，
//!   避免进程在写入中途异常退出留下半截损坏的文件。
//! - **可靠性**：启动恢复时校验快照位置仍在任一显示器可视区域内（防止
//!   多显示器拔掉/变更后窗口被恢复到了丢失的屏幕上）；移动/缩放用防抖合并
//!   落盘，避免连续 Move/Resize 事件洪峰频繁写盘；程序退出时兜底再保存一次。

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{PhysicalPosition, Runtime, WebviewWindow, WindowEvent};

/// 窗口位置快照（物理像素，随 DPI 缩放自动取整）。
/// 坐标相对虚拟屏幕（主屏左上角为原点）。
///
/// 统一使用物理像素原因：`Window::outer_position` 与 `Monitor::position/size`
/// 在 Tauri v2 均返回物理坐标，混用逻辑坐标会在高 DPI（缩放率 ≠ 1）下产生
/// 偏移。存储物理像素、恢复时以物理坐标写入，保持端到端一致。
///
/// 窗口尺寸由 `tauri.conf.json` 固定（不可调整），因此此处仅持久化屏幕位置；
/// `width/height` 保留字段以兼容旧版配置文件（反序列化时忽略）。
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct WindowSnapshot {
    x: i32,
    y: i32,
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
}

fn config_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ttplayer-next")
        .join("window_state.json")
}

/// 读取已保存的窗口快照；文件缺失、损坏（非 UTF-8/非法 JSON）时返回 None，
/// 不影响启动流程。
fn load_snapshot() -> Option<WindowSnapshot> {
    let content = std::fs::read_to_string(config_path()).ok()?;
    serde_json::from_str(&content).ok()
}

/// 原子写入快照：先写临时文件，再 rename 覆盖正式文件。
fn persist_snapshot(snap: &WindowSnapshot) -> std::io::Result<()> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string(snap)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, path)
}

/// 快照位置是否仍落在至少一个显示器可视区域内。
fn snapshot_visible<R: Runtime>(win: &WebviewWindow<R>, snap: &WindowSnapshot) -> bool {
    let Ok(monitors) = win.available_monitors() else {
        // 无法枚举显示器时保守放行（交由系统处理）。
        return true;
    };
    for m in monitors {
        let pos = m.position();
        let size = m.size();
        let (mx, my) = (pos.x, pos.y);
        let (mw, mh) = (size.width as i64, size.height as i64);
        // 窗口左上角（snap.x/y）需落在该显示器矩形左上角所在坐标范围内，
        // 同时至少保留下边缘一段在屏内（允许标题栏浮出贴顶）。
        let corner_inside = snap.x >= mx
            && snap.y >= my
            && (snap.x as i64) < mx as i64 + mw
            && (snap.y as i64) < my as i64 + mh;
        let bottom_inside = (snap.y as i64) <= my as i64 + mh - 40;
        if corner_inside && bottom_inside {
            return true;
        }
    }
    false
}

/// 启动时应用已保存的窗口位置（若有效且可见则恢复到该位置）。
/// 窗口尺寸由配置固定，不在此处设置。
pub fn restore<R: Runtime>(win: &WebviewWindow<R>) -> bool {
    let Some(snap) = load_snapshot() else {
        return false;
    };
    if !snapshot_visible(win, &snap) {
        tracing::info!("window_state: saved position off-screen, ignoring");
        return false;
    }
    let _ = win.set_position(PhysicalPosition::new(snap.x, snap.y));
    true
}

/// 安装主窗口几何状态的自动保存。
///
/// 监听 Move/Resize 事件，仅更新"最后变化时刻"（时间戳，毫秒）。后台单个
/// 常驻线程每 50ms 检查：若距上次变化已超过 `DEBOUNCE_MS`，则认为移动/缩放
/// 已停稳，抓取一次当前几何并落盘；否则继续等待。这比"每事件派生线程"更
/// 优雅，移动过程中不会产生写盘洪峰，停稳后只写一次。
pub fn install_save<R: Runtime>(win: &WebviewWindow<R>) {
    use std::sync::atomic::{AtomicU64, Ordering};

    const DEBOUNCE_MS: u64 = 250;
    const POLL_MS: u64 = 50;

    // 记录最近一次产生变化的时间（毫秒）。
    let last_change = std::sync::Arc::new(AtomicU64::new(0));
    // 已落盘的几何快照，避免未变化时重复写盘。
    let saved_geom = std::sync::Arc::new(std::sync::Mutex::new(None::<WindowSnapshot>));

    let change_evt = last_change.clone();
    let win_clone = win.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Moved(_) | WindowEvent::Resized(_) = event {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            change_evt.store(now, Ordering::SeqCst);
        }
    });

    let last_change = last_change.clone();
    let saved_geom = saved_geom.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(std::time::Duration::from_millis(POLL_MS));
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let last = last_change.load(Ordering::SeqCst);
            if last == 0 {
                continue; // 尚无可保存的来源（从未移动过）
            }
            if now.saturating_sub(last) < DEBOUNCE_MS {
                continue; // 仍处于移动/缩放中，等待稳定
            }
            // 位置与上次一致则跳过（覆盖用户未变化的场景）
            if let Ok(pos) = win_clone.outer_position() {
                let snap = WindowSnapshot {
                    x: pos.x,
                    y: pos.y,
                    width: 0,
                    height: 0,
                };
                let mut sg = saved_geom.lock().unwrap();
                if sg.as_ref() == Some(&snap) {
                    continue;
                }
                *sg = Some(snap);
                let snap = *sg.as_ref().unwrap();
                drop(sg);
                if let Err(e) = persist_snapshot(&snap) {
                    tracing::warn!("window_state: save failed: {}", e);
                }
                // 落盘后标记为已保存（此轮结束），下轮依靠几何不变自跳过。
            }
        }
    });
}

/// 程序退出兜底：最后一次保存当前窗口位置，保证关闭时的精确屏幕位置被记录。
pub fn save_on_exit<R: Runtime>(win: &WebviewWindow<R>) {
    if let Ok(pos) = win.outer_position() {
        let snap = WindowSnapshot {
            x: pos.x,
            y: pos.y,
            width: 0,
            height: 0,
        };
        if let Err(e) = persist_snapshot(&snap) {
            tracing::warn!("window_state: save_on_exit failed: {}", e);
        }
    }
}
