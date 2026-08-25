import { invoke } from '@tauri-apps/api/core';

/** 扫描到的字体条目（与后端 FontEntry 对应）。 */
export interface FontEntry {
  /** 字体家族名（CSS font-family 名）。 */
  family: string;
  /** 源文件绝对路径。 */
  path: string;
  /** 扩展名（小写，不含点）。 */
  ext: string;
}

/** 一个已选中的字体（含持久化路径和 family 名）。 */
export interface FontSelection {
  path: string;
  family: string;
}

/** 自定义字体配置（与后端 FontSettings 对应）。 */
export interface FontSettings {
  /** 用户额外添加的扫描目录列表。 */
  source_dirs: string[];
  /** 全局界面字体；null 表示使用系统默认。 */
  global_font: FontSelection | null;
  /** 歌词字体；null 表示使用系统默认。 */
  lyrics_font: FontSelection | null;
}

/** 扫描用户目录 + 系统字体目录，返回所有可用字体。 */
export async function fontsScan(): Promise<FontEntry[]> {
  return invoke('fonts_scan');
}

/** 把目录加入扫描列表。 */
export async function fontsAddSourceDir(dir: string): Promise<boolean> {
  return invoke('fonts_add_source_dir', { dir });
}

/** 从扫描列表移除目录。 */
export async function fontsRemoveSourceDir(dir: string): Promise<boolean> {
  return invoke('fonts_remove_source_dir', { dir });
}

/** 读取当前字体配置。 */
export async function fontsGetSettings(): Promise<FontSettings> {
  return invoke('fonts_get_settings');
}

/** 设置全局界面字体。传 family 名；null 恢复系统默认。 */
export async function fontsSetGlobal(family: string | null): Promise<FontSettings> {
  return invoke('fonts_set_global', { family });
}

/** 设置歌词字体。传 family 名；null 恢复系统默认。 */
export async function fontsSetLyrics(family: string | null): Promise<FontSettings> {
  return invoke('fonts_set_lyrics', { family });
}

/** 恢复全部自定义字体为系统默认。 */
export async function fontsReset(): Promise<FontSettings> {
  return invoke('fonts_reset');
}

/** 读取某字体文件的 base64 编码（前端拼 data URI 注册 FontFace）。 */
export async function fontsLoadBase64(path: string): Promise<string> {
  return invoke('fonts_load_base64', { path });
}

/** 由文件路径推导 MIME 类型片段（供 data URI 使用）。 */
export function fontMimeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'otf':
      return 'font/otf';
    case 'woff':
      return 'font/woff';
    case 'woff2':
      return 'font/woff2';
    case 'ttf':
      return 'font/ttf';
    default:
      return 'font/ttf';
  }
}