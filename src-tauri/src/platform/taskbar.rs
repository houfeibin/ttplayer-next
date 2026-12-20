//! Taskbar thumbnail playback buttons (ITaskbarList3) — 阶段 1.3, Windows only.
//!
//! 在主窗口任务栏缩略图上添加 上一首 / 播放暂停 / 下一首 三个按钮，点击经
//! `WM_COMMAND` 转发为前端既有的 `global-hotkey` 事件（payload 复用热键约定：
//! `prev` / `play_pause` / `next`），前端零改动。
//!
//! # 实现约束（对应改造文档 §4.2）
//!
//! - ITaskbarList3 是 STA COM 对象：创建与所有方法调用只在主线程
//!   （Tauri setup 与 `run_on_main_thread` 闭包都在主线程执行）。跨线程
//!   仅传递裸指针 / HWND 数值，由 [`taskbar_ref`] 的安全不变量注释约束。
//! - Explorer 重启后任务栏重建，窗口收到广播消息 `TaskbarCreated`，
//!   此时重新添加按钮。
//! - 播放状态切换时由事件推送线程经 `AppHandle::run_on_main_thread`
//!   调用 [`update_play_state`]，仅交换播放/暂停按钮图标。

#![cfg(windows)]

use std::ffi::c_void;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicPtr, Ordering};

use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateBitmap, CreateCompatibleDC, CreateDIBSection,
    CreateSolidBrush, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, HBITMAP, HBRUSH, HDC, Polygon,
    ReleaseDC, SelectObject,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
};
use windows::Win32::UI::Shell::{
    ITaskbarList3, THB_FLAGS, THB_ICON, THB_TOOLTIP, THBF_ENABLED, THUMBBUTTON, THUMBBUTTONMASK,
    TaskbarList,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallWindowProcW, CreateIconIndirect, DefWindowProcW, GWLP_WNDPROC, HICON, ICONINFO,
    RegisterWindowMessageW, SetWindowLongPtrW, WM_COMMAND, WNDPROC,
};
use windows::core::w;

// ――― Button command IDs (arbitrary; must not clash with app menu ids) ―――
const ID_PREV: u32 = 2001;
const ID_TOGGLE: u32 = 2002;
const ID_NEXT: u32 = 2003;

// ――― Global state ―――
// COM object + icons live on the main thread; other threads only marshal via
// run_on_main_thread. Raw values are stored as atomics for cross-thread reads.
static TASKBAR_PTR: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);
static ORIGINAL_WNDPROC: AtomicIsize = AtomicIsize::new(0);
static INSTALLED: AtomicBool = AtomicBool::new(false);
static ICON_PREV: AtomicIsize = AtomicIsize::new(0);
static ICON_PLAY: AtomicIsize = AtomicIsize::new(0);
static ICON_PAUSE: AtomicIsize = AtomicIsize::new(0);
static ICON_NEXT: AtomicIsize = AtomicIsize::new(0);
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static TASKBAR_CREATED_MSG: AtomicIsize = AtomicIsize::new(0);

/// Install thumbnail buttons on the main window. Call from setup (main thread).
pub fn install(app: &AppHandle) {
    if let Err(e) = install_inner(app) {
        tracing::warn!("taskbar thumbnail buttons unavailable: {e}");
    }
}

fn install_inner(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "no main window".to_string())?;
    let hwnd: HWND = win.hwnd().map_err(|e| format!("no hwnd: {e}"))?;
    let _ = APP_HANDLE.set(app.clone());
    MAIN_HWND.store(hwnd.0 as isize, Ordering::SeqCst);
    let taskbar_created = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
    TASKBAR_CREATED_MSG.store(taskbar_created as isize, Ordering::SeqCst);

    unsafe {
        // Tauri/tao 通常已在主线程初始化 COM；此处补 STA 初始化，S_FALSE /
        // RPC_E_CHANGED_MODE 均表示可沿用现状，故忽略返回值。
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let _ = hr;

        let taskbar: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_ALL)
            .map_err(|e| format!("CoCreateInstance(TaskbarList): {e}"))?;
        taskbar.HrInit().map_err(|e| format!("HrInit: {e}"))?;

        // Draw the four 16×16 ARGB icons.
        let icon_prev = create_glyph_icon(Glyph::Prev);
        let icon_play = create_glyph_icon(Glyph::Play);
        let icon_pause = create_glyph_icon(Glyph::Pause);
        let icon_next = create_glyph_icon(Glyph::Next);
        ICON_PREV.store(icon_prev.0 as isize, Ordering::SeqCst);
        ICON_PLAY.store(icon_play.0 as isize, Ordering::SeqCst);
        ICON_PAUSE.store(icon_pause.0 as isize, Ordering::SeqCst);
        ICON_NEXT.store(icon_next.0 as isize, Ordering::SeqCst);

        let buttons = build_button_array(icon_prev, icon_play, icon_next);
        taskbar
            .ThumbBarAddButtons(hwnd, &buttons)
            .map_err(|e| format!("ThumbBarAddButtons: {e}"))?;

        // Persist the COM pointer for later main-thread-only use. The object
        // is intentionally leaked for the app lifetime; it is never
        // dereferenced from a non-main thread (see taskbar_ref invariant).
        let raw: *mut c_void = std::mem::transmute_copy(&taskbar);
        TASKBAR_PTR.store(raw, Ordering::SeqCst);
        std::mem::forget(taskbar);

        // Subclass the window proc to receive WM_COMMAND from thumb buttons.
        let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, hook_proc as *mut c_void as isize);
        if prev != 0 {
            ORIGINAL_WNDPROC.store(prev, Ordering::SeqCst);
        }
    }

    INSTALLED.store(true, Ordering::SeqCst);
    tracing::info!("taskbar thumbnail buttons installed");
    Ok(())
}

/// Reconstruct the stored `ITaskbarList3` reference.
///
/// Returns a `ManuallyDrop` wrapper — the underlying COM pointer was leaked
/// once at install time to hold the only reference for the app lifetime, so
/// reconstruction must NEVER call `Release()` on drop. A plain owned wrapper
/// released that sole reference when it went out of scope, destroying the
/// in-proc proxy; the next play-state change then called through the freed
/// vtable → STATUS_ACCESS_VIOLATION (0xC0000005) crash on play.
///
/// # Safety invariant
/// The pointer was CoCreated on the main thread and is only ever
/// dereferenced on the main thread (all callers marshal via
/// `run_on_main_thread` or run in setup).
fn taskbar_ref() -> Option<std::mem::ManuallyDrop<ITaskbarList3>> {
    let ptr = TASKBAR_PTR.load(Ordering::SeqCst);
    if ptr.is_null() {
        None
    } else {
        // ITaskbarList3 is a #[repr(transparent)] wrapper over *mut c_void,
        // so a transmute_copy of the pointer value reconstructs the wrapper.
        Some(std::mem::ManuallyDrop::new(unsafe {
            std::mem::transmute_copy::<*mut c_void, ITaskbarList3>(&ptr)
        }))
    }
}

fn hicon_from_atomic(v: &AtomicIsize) -> HICON {
    HICON(v.load(Ordering::SeqCst) as *mut c_void)
}

fn hwnd_from_atomic() -> HWND {
    HWND(MAIN_HWND.load(Ordering::SeqCst) as *mut c_void)
}

/// Called from the event push thread on play-state changes; marshals the
/// icon swap onto the main thread.
pub fn update_play_state(app: &AppHandle, playing: bool) {
    if !INSTALLED.load(Ordering::SeqCst) {
        return;
    }
    tracing::info!("taskbar: update_play_state playing={playing}");
    let _ = app.run_on_main_thread(move || unsafe {
        let hwnd = hwnd_from_atomic();
        if hwnd.0.is_null() {
            return;
        }
        let Some(taskbar) = taskbar_ref() else { return };
        let buttons = build_button_array(
            hicon_from_atomic(&ICON_PREV),
            hicon_from_atomic(if playing { &ICON_PAUSE } else { &ICON_PLAY }),
            hicon_from_atomic(&ICON_NEXT),
        );
        if taskbar.ThumbBarUpdateButtons(hwnd, &buttons).is_err() {
            let _ = taskbar.ThumbBarAddButtons(hwnd, &buttons);
        }
    });
}

fn build_button_array(icon_prev: HICON, icon_toggle: HICON, icon_next: HICON) -> [THUMBBUTTON; 3] {
    fn tip(text: &str) -> [u16; 260] {
        let mut buf = [0u16; 260];
        for (i, ch) in text.encode_utf16().take(259).enumerate() {
            buf[i] = ch;
        }
        buf
    }
    fn button(id: u32, icon: HICON, text: &str) -> THUMBBUTTON {
        THUMBBUTTON {
            dwMask: THUMBBUTTONMASK(THB_ICON.0 | THB_TOOLTIP.0 | THB_FLAGS.0),
            iId: id,
            iBitmap: 0,
            hIcon: icon,
            szTip: tip(text),
            dwFlags: THBF_ENABLED,
        }
    }
    [
        button(ID_PREV, icon_prev, "Previous"),
        button(ID_TOGGLE, icon_toggle, "Play/Pause"),
        button(ID_NEXT, icon_next, "Next"),
    ]
}

unsafe extern "system" fn hook_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    // Thumb-button clicks arrive as WM_COMMAND with our button ids in the
    // low word of wParam. Other WM_COMMAND sources (menus etc.) fall through.
    if msg == WM_COMMAND {
        let id = (wparam.0 & 0xFFFF) as u32;
        let action = match id {
            ID_PREV => Some("prev"),
            ID_TOGGLE => Some("play_pause"),
            ID_NEXT => Some("next"),
            _ => None,
        };
        if let Some(payload) = action {
            if let Some(app) = APP_HANDLE.get() {
                let _ = app.emit("global-hotkey", payload);
            }
            return LRESULT(0);
        }
    } else {
        // Explorer restarted → taskbar recreated → re-add our buttons.
        let created = TASKBAR_CREATED_MSG.load(Ordering::SeqCst);
        if created != 0 && msg == created as u32 {
            if let Some(taskbar) = taskbar_ref() {
                let hwnd2 = hwnd_from_atomic();
                let buttons = build_button_array(
                    hicon_from_atomic(&ICON_PREV),
                    hicon_from_atomic(&ICON_PLAY),
                    hicon_from_atomic(&ICON_NEXT),
                );
                unsafe {
                    let _ = taskbar.HrInit();
                    let _ = taskbar.ThumbBarAddButtons(hwnd2, &buttons);
                }
            }
        }
    }
    let orig = ORIGINAL_WNDPROC.load(Ordering::SeqCst);
    if orig != 0 {
        // orig is the previous WNDPROC captured as isize by SetWindowLongPtrW.
        unsafe {
            CallWindowProcW(
                std::mem::transmute::<isize, WNDPROC>(orig),
                hwnd,
                msg,
                wparam,
                lparam,
            )
        }
    } else {
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }
}

// ―――――――――――― Icon drawing (GDI, 16×16 32bpp ARGB) ――――――――――――

#[derive(Clone, Copy)]
enum Glyph {
    Prev,
    Play,
    Pause,
    Next,
}

/// Draw a white glyph on a transparent 16×16 ARGB icon.
///
/// GDI writes RGB but leaves the alpha channel at 0, so after drawing we set
/// alpha = 255 for every non-black pixel (the glyph is pure white on black).
unsafe fn create_glyph_icon(glyph: Glyph) -> HICON {
    unsafe {
        let hdc_screen = GetDC(None);
        let bi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: 16,
                biHeight: -16, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let hbmp_color: HBITMAP =
            CreateDIBSection(Some(hdc_screen), &bi, DIB_RGB_COLORS, &mut bits, None, 0)
                .unwrap_or_default();
        // Monochrome 1bpp mask (alpha is carried by the color bitmap).
        let hbmp_mask: HBITMAP = CreateBitmap(16, 16, 1, 1, None);

        let hdc: HDC = CreateCompatibleDC(Some(hdc_screen));
        let old_bmp = SelectObject(hdc, hbmp_color.into());
        let brush: HBRUSH = CreateSolidBrush(COLORREF(0x00FFFFFF));
        let old_brush = SelectObject(hdc, brush.into());

        let poly = |points: &[(i32, i32)]| {
            let pts: Vec<POINT> = points.iter().map(|&(x, y)| POINT { x, y }).collect();
            let _ = Polygon(hdc, &pts);
        };
        match glyph {
            Glyph::Prev => {
                poly(&[(11, 3), (11, 13), (3, 8)]);
                poly(&[(3, 3), (5, 3), (5, 13), (3, 13)]);
            }
            Glyph::Next => {
                poly(&[(5, 3), (5, 13), (13, 8)]);
                poly(&[(11, 3), (13, 3), (13, 13), (11, 13)]);
            }
            Glyph::Play => {
                poly(&[(5, 3), (5, 13), (13, 8)]);
            }
            Glyph::Pause => {
                poly(&[(4, 3), (7, 3), (7, 13), (4, 13)]);
                poly(&[(9, 3), (12, 3), (12, 13), (9, 13)]);
            }
        }
        // Post-process alpha: GDI left alpha at 0 for all pixels.
        if !bits.is_null() {
            let bytes = bits as *mut u8;
            for i in 0..(16 * 16) {
                let off = i * 4;
                let b = *bytes.add(off);
                let g = *bytes.add(off + 1);
                let r = *bytes.add(off + 2);
                if b != 0 || g != 0 || r != 0 {
                    *bytes.add(off + 3) = 255;
                }
            }
        }

        SelectObject(hdc, old_brush);
        SelectObject(hdc, old_bmp);
        let _ = DeleteObject(brush.into());
        let _ = DeleteDC(hdc);

        let info = ICONINFO {
            fIcon: true.into(),
            xHotspot: 0,
            yHotspot: 0,
            hbmMask: hbmp_mask,
            hbmColor: hbmp_color,
        };
        let hicon = CreateIconIndirect(&info).unwrap_or_default();
        let _ = DeleteObject(hbmp_color.into());
        let _ = DeleteObject(hbmp_mask.into());
        ReleaseDC(None, hdc_screen);
        hicon
    }
}
