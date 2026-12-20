import { invoke } from '@tauri-apps/api/core';

/** 桌面歌词字号范围（与后端 desktop_lyrics.rs 常量保持一致） */
export const DESKTOP_LYRICS_FONT_MIN = 12;
export const DESKTOP_LYRICS_FONT_MAX = 48;
export const DESKTOP_LYRICS_FONT_DEFAULT = 28;
export const DESKTOP_LYRICS_FONT_FAMILY_DEFAULT = 'system-ui, sans-serif';
export const DESKTOP_LYRICS_FONT_COLOR_DEFAULT = '#a78bfa';
/** 窗口不透明度范围与默认值（与后端常量一致） */
export const DESKTOP_LYRICS_OPACITY_MIN = 0.1;
export const DESKTOP_LYRICS_OPACITY_MAX = 1.0;
export const DESKTOP_LYRICS_OPACITY_DEFAULT = 1.0;

export interface LyricsGeometry {
  /** 逻辑像素，x/y 相对虚拟屏幕主显示器原点 */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopLyricsSettings {
  font_size: number;
  locked: boolean;
  font_family: string;
  bold: boolean;
  italic: boolean;
  font_color: string;
  /** 卡拉OK逐字播放模式 */
  karaoke: boolean;
  /** 显示行数：1=单行，2=双行 */
  line_count: number;
  /** 显示方向："horizontal" 或 "vertical" */
  direction: string;
  /** 窗口不透明度（0.1~1.0） */
  opacity: number;
  /** 横向模式窗口几何（后端 JSON 持久化；undefined = 未保存） */
  geometry_horizontal?: LyricsGeometry;
  /** 纵向模式窗口几何（后端 JSON 持久化；undefined = 未保存） */
  geometry_vertical?: LyricsGeometry;
}

/** 读取桌面歌词设置。 */
export async function desktopLyricsGet(): Promise<DesktopLyricsSettings> {
  return invoke('desktop_lyrics_get');
}

/**
 * 更新桌面歌词设置。任一参数为 `undefined` 时保持原值。后端会持久化并向
 * 所有窗口广播 `desktop-lyrics-settings-changed` 事件，调用方无需自行 emit。
 *
 * 注意：Tauri 2 会把 invoke 参数 key 做 camelCase→snake_case 转换以匹配
 * Rust 命令参数名（如 `fontSize` → `font_size`）。因此这里接收与
 * `DesktopLyricsSettings` 一致的 snake_case 字段，内部映射成 camelCase
 * 后再传给 invoke，否则后端参数匹配不到、变更静默丢失。
 */
export async function desktopLyricsSet(params: {
  font_size?: number;
  locked?: boolean;
  font_family?: string;
  bold?: boolean;
  italic?: boolean;
  font_color?: string;
  karaoke?: boolean;
  line_count?: number;
  direction?: string;
  opacity?: number;
  geometry_horizontal?: LyricsGeometry;
  geometry_vertical?: LyricsGeometry;
}): Promise<DesktopLyricsSettings> {
  return invoke('desktop_lyrics_set', {
    fontSize: params.font_size,
    locked: params.locked,
    fontFamily: params.font_family,
    bold: params.bold,
    italic: params.italic,
    fontColor: params.font_color,
    karaoke: params.karaoke,
    lineCount: params.line_count,
    direction: params.direction,
    opacity: params.opacity,
    geometryHorizontal: params.geometry_horizontal,
    geometryVertical: params.geometry_vertical,
  });
}

/** 恢复所有桌面歌词设置到默认值。 */
export async function desktopLyricsReset(): Promise<DesktopLyricsSettings> {
  return invoke('desktop_lyrics_reset');
}

/**
 * 获取鼠标在屏幕上的物理坐标（像素）。
 * 用于桌面歌词锁定后轮询检测鼠标是否在右上角解锁按钮区域，
 * 以便动态切换 `setIgnoreCursorEvents` 实现穿透 + 可交互共存。
 */
export async function getCursorPosition(): Promise<[number, number]> {
  return invoke<[number, number]>('get_cursor_position');
}
