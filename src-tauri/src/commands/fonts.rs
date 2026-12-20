//! 自定义字体功能
//!
//! 从用户选择的多个目录 + 系统字体目录扫描字体文件（.ttf/.otf/.woff/.woff2），
//! 解析出每个字体的 family 名。用户选中某字体设为「全局界面字体」或「歌词字体」时，
//! 后端将该字体文件拷贝进应用数据目录持久化（即使原始目录被删除仍可正常使用），
//! 并在启动时通过 config 文件恢复选择。
//!
//! - 全局界面字体：注入到主窗口 CSS 变量 `--font-body`，强接管大部分界面文字。
//! - 歌词字体：同步到主面板/全屏歌词 store 的 `fontFamily`，并透传到桌面歌词窗口
//!   （复用 desktop_lyrics `font_family` 通道）。
//!
//! 字体字节通过 base64 data URI 由前端 `document.fonts.add()` 注册，以绕开 CSP
//! `font-src 'self' data:` 仅允许 self/data 的限制（本地路径无法直接以 URL 加载）。

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::Emitter;
use tauri::State;

use crate::AppState;

/// 单个扫描到的字体条目。
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FontEntry {
    /// 字体家族名（family），即 CSS font-family 名。
    pub family: String,
    /// 源文件绝对路径（扫描时的路径；选中后可能被拷贝到应用数据目录）。
    pub path: String,
    /// 扩展名（小写，不含点）。
    pub ext: String,
}

/// 一个已选中的字体（含持久化路径和解析出的 family 名）。
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FontSelection {
    /// 被拷贝到应用数据目录后的绝对路径。
    pub path: String,
    /// family 名（CSS font-family 名），供 FontFace 注册与 CSS 引用。
    pub family: String,
}

/// 自定义字体的持久化配置。
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FontSettings {
    /// 用户额外添加的扫描目录列表。
    #[serde(default)]
    pub source_dirs: Vec<String>,
    /// 全局界面字体。`None` 表示恢复系统默认。
    #[serde(default)]
    pub global_font: Option<FontSelection>,
    /// 歌词字体。`None` 表示恢复系统默认。
    #[serde(default)]
    pub lyrics_font: Option<FontSelection>,
}

impl Default for FontSettings {
    fn default() -> Self {
        Self {
            source_dirs: Vec::new(),
            global_font: None,
            lyrics_font: None,
        }
    }
}

/// 支持的字体扩展名（小写）。
const FONT_EXTS: &[&str] = &["ttf", "otf", "woff", "woff2"];

fn data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("ttplayer-next")
}

/// 拷贝字体文件的持久化目录。
fn fonts_dir() -> PathBuf {
    data_dir().join("fonts")
}

fn config_path() -> PathBuf {
    data_dir().join("fonts_settings.json")
}

// ── family 名解析（ttf-parser）─────────────────────────────────────────

/// 从字体文件解析出 family 名。失败（非法文件）返回 `None`。
fn parse_family(path: &Path) -> Option<String> {
    let data = std::fs::read(path).ok()?;
    let face = ttf_parser::Face::parse(&data, 0).ok()?;

    // 优先取「Windows 命名表(Family + Subfamily)」，中文系统常用；
    // 取不到再回退到 PostScript / 全名。
    let family = face
        .names()
        .into_iter()
        .find(|n| {
            n.name_id == ttf_parser::name_id::TYPOGRAPHIC_FAMILY
                || n.name_id == ttf_parser::name_id::FAMILY
        })
        .and_then(|n| n.to_string())
        .unwrap_or_default();

    Some(if family.is_empty() {
        // 回退：文件名去掉扩展名作为 family 名
        path.file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Unnamed Font")
            .to_string()
    } else {
        family
    })
}

/// 递归扫描单个目录，收集其中的字体条目。
fn scan_dir(root: &Path, out: &mut Vec<FontEntry>) {
    if !root.is_dir() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_dir(&path, out);
        } else {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();
            if !FONT_EXTS.contains(&ext.as_str()) {
                continue;
            }
            if let Some(family) = parse_family(&path) {
                out.push(FontEntry {
                    family,
                    path: path.to_string_lossy().into_owned(),
                    ext,
                });
            }
        }
    }
}

/// 系统字体目录（Windows / macOS / Linux 常见位置）。
fn system_font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Some(f) = dirs::font_dir() {
            dirs.push(f);
        }
        // Windows 用户级字体（User fonts）
        if let Some(appdata) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(
                PathBuf::from(appdata)
                    .join("Microsoft")
                    .join("Windows")
                    .join("Fonts"),
            );
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(f) = dirs::font_dir() {
            dirs.push(f);
        }
        dirs.push(PathBuf::from("/Library/Fonts"));
        dirs.push(PathBuf::from("/System/Library/Fonts"));
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(f) = dirs::font_dir() {
            dirs.push(f);
        }
        dirs.push(PathBuf::from("/usr/share/fonts"));
        dirs.push(PathBuf::from("/usr/local/share/fonts"));
    }
    // 兜底
    if dirs.is_empty() {
        if let Some(f) = dirs::font_dir() {
            dirs.push(f);
        }
    }
    dirs
}

/// 加载持久化配置（带缺省）。
fn load_settings() -> FontSettings {
    match std::fs::read_to_string(config_path()) {
        Ok(content) => serde_json::from_str::<FontSettings>(&content).unwrap_or_default(),
        Err(_) => FontSettings::default(),
    }
}

fn persist_settings(settings: &FontSettings) -> std::io::Result<()> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string(settings)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
    std::fs::write(path, json)
}

/// 确保某字体文件被拷贝到应用数据目录，并解析其 family 名。
/// 返回持久化的 `FontSelection`。
fn ensure_copied(source: &str) -> Result<FontSelection, String> {
    let src = PathBuf::from(source);
    let Some(file_name) = src.file_name() else {
        return Err("字体路径无效".into());
    };
    let font_dir = fonts_dir();
    std::fs::create_dir_all(&font_dir).map_err(|e| format!("创建字体目录失败: {e}"))?;

    let dest = font_dir.join(file_name);
    if src.exists() {
        if let Err(e) = std::fs::copy(&src, &dest) {
            // 源存在但复制失败（如文件被占用）：尽力而为，若目标已存在则复用
            if !dest.exists() {
                return Err(format!("复制字体失败: {e}"));
            }
        }
    } else if !dest.exists() {
        return Err("字体源文件不存在".into());
    }

    let family = parse_family(&dest).ok_or("无法解析字体 family 名".to_string())?;
    Ok(FontSelection {
        path: dest.to_string_lossy().into_owned(),
        family,
    })
}

// ── 对外命令 ──────────────────────────────────────────────────────────

/// 扫描所有候选（用户目录 + 系统目录），供设置选择。内部复用同一扫描逻辑。
fn scan_all() -> Vec<FontEntry> {
    let settings = load_settings();
    let mut dirs: Vec<PathBuf> = settings.source_dirs.iter().map(PathBuf::from).collect();
    dirs.extend(system_font_dirs());

    let mut out: Vec<FontEntry> = Vec::new();
    for dir in &dirs {
        scan_dir(dir, &mut out);
    }

    let mut seen = std::collections::HashSet::new();
    out.retain(|e| seen.insert(e.path.clone()));

    out.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()));
    out
}

/// 扫描用户目录 + 系统字体目录，返回所有可用字体。
#[tauri::command]
pub fn fonts_scan(_state: State<'_, AppState>) -> Vec<FontEntry> {
    scan_all()
}

/// 把目录加入扫描列表。
#[tauri::command]
pub fn fonts_add_source_dir(_app: tauri::AppHandle, dir: String) -> Result<bool, String> {
    let path = PathBuf::from(&dir);
    if !path.is_dir() {
        return Err("目录不存在".into());
    }
    let mut settings = load_settings();
    if settings.source_dirs.iter().any(|d| d == &dir) {
        return Ok(true); // 已存在，幂等
    }
    settings.source_dirs.push(dir);
    persist_settings(&settings).map_err(|e| format!("保存失败: {e}"))?;
    Ok(true)
}

/// 从扫描列表移除目录。
#[tauri::command]
pub fn fonts_remove_source_dir(_app: tauri::AppHandle, dir: String) -> Result<bool, String> {
    let mut settings = load_settings();
    settings.source_dirs.retain(|d| d != &dir);
    persist_settings(&settings).map_err(|e| format!("保存失败: {e}"))?;
    Ok(true)
}

/// 读取当前字体配置。
#[tauri::command]
pub fn fonts_get_settings(_state: State<'_, AppState>) -> FontSettings {
    load_settings()
}

/// 设置全局界面字体。`family` 为扫描列表中某字体的 family 名；`None` 时恢复默认。
/// 会将该字体（按 family 从扫描结果解析源文件）拷贝进应用数据目录持久化。
#[tauri::command]
pub fn fonts_set_global(
    app: tauri::AppHandle,
    family: Option<String>,
) -> Result<FontSettings, String> {
    set_font(app, family, true)
}

/// 设置歌词字体。`family=None` 时恢复默认。
#[tauri::command]
pub fn fonts_set_lyrics(
    app: tauri::AppHandle,
    family: Option<String>,
) -> Result<FontSettings, String> {
    set_font(app, family, false)
}

fn set_font(
    app: tauri::AppHandle,
    family: Option<String>,
    is_global: bool,
) -> Result<FontSettings, String> {
    let mut settings = load_settings();
    let persisted = match family {
        Some(f) => {
            // 按 family 名从扫描结果中解析源路径（family 是稳定唯一标识，
            // 而持久化/拷贝后 path 已变，不能作为匹配键）。
            let source_path = scan_all()
                .into_iter()
                .find(|e| e.family == f)
                .map(|e| e.path)
                .ok_or_else(|| format!("未找到字体系列: {f}"))?;
            Some(ensure_copied(&source_path)?)
        }
        None => None,
    };
    if is_global {
        settings.global_font = persisted;
    } else {
        settings.lyrics_font = persisted;
    }
    persist_settings(&settings).map_err(|e| format!("保存失败: {e}"))?;

    let _ = app.emit("fonts-settings-changed", &settings);
    Ok(settings)
}

/// 恢复全局界面字体为系统默认。
#[tauri::command]
pub fn fonts_reset(app: tauri::AppHandle) -> Result<FontSettings, String> {
    let mut settings = load_settings();
    settings.global_font = None;
    settings.lyrics_font = None;
    persist_settings(&settings).map_err(|e| format!("保存失败: {e}"))?;
    let _ = app.emit("fonts-settings-changed", &settings);
    Ok(settings)
}

/// 读取某字体文件的 base64 编码（data URI 前缀由前端拼接）。
/// 用于前端 `document.fonts.add()` 注册字体，绕开 CSP。
#[tauri::command]
pub fn fonts_load_base64(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("字体文件不存在".into());
    }
    let data = std::fs::read(&p).map_err(|e| format!("读取字体失败: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(data))
}
