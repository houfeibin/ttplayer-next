import { emitTo } from '@tauri-apps/api/event';
import type { FontSelection } from '@/utils/ipc';
import { desktopLyricsSet, fontMimeFromExt, fontsLoadBase64 } from '@/utils/ipc';
import { useLyricsStore } from '@/stores/lyrics';

const extFromPath = (p: string) => (p.split('.').pop() ?? 'ttf').toLowerCase();

/**
 * 从字体文件路径加载 base64 并注册为 FontFace（不依赖主窗口 event）。
 * 幂等：同一 family 已注册则跳过。返回是否成功新注册。
 */
export async function registerCustomFontFromPath(family: string, path: string): Promise<boolean> {
  const existing = Array.from(document.fonts as FontFaceSet).find(
    (f) => f.family.replace(/^["']|["']$/g, '') === family,
  );
  if (existing) return true;
  try {
    const b64 = await fontsLoadBase64(path);
    const mime = fontMimeFromExt(extFromPath(path));
    const face = new FontFace(family, `url(data:${mime};base64,${b64})`);
    await face.load();
    document.fonts.add(face);
    return true;
  } catch (e) {
    console.error(`[TTPlayer] 注册自定义字体失败: ${family}`, e);
    return false;
  }
}

/**
 * 加载某个字体文件（base64 data URI）并注册为 FontFace。
 * 幂等：同一 family 已注册则跳过。返回是否为成功新注册。
 */
export async function registerCustomFont(sel: FontSelection): Promise<boolean> {
  return registerCustomFontFromPath(sel.family, sel.path);
}

/**
 * 将歌词字体应用到主面板/全屏（lyrics store fontFamily）与桌面歌词窗口
 * （desktop lyrics font_family + 推送字体字节供其注册）。
 * `sel` 为 null 时恢复系统默认。
 */
export async function applyLyricsFont(sel: FontSelection | null): Promise<void> {
  if (sel) {
    const ok = await registerCustomFont(sel);
    if (!ok) return;
    const famStr = `"${sel.family}", system-ui, sans-serif`;
    useLyricsStore.getState().setFontFamily(famStr);
    // 供全屏歌词（独立 DOM，走各自 CSS 变量）引用自定义歌词字体
    document.documentElement.style.setProperty('--lyrics-font-family', famStr);
    // 同步桌面歌词窗口的字体族名 + 推送字体字节供其注册
    await desktopLyricsSet({ font_family: famStr });
    await emitTo('lyrics-desktop', 'lyrics-font-updated', {
      family: sel.family,
      path: sel.path,
    });
  } else {
    const defaultStr = 'system-ui, sans-serif';
    useLyricsStore.getState().setFontFamily(defaultStr);
    document.documentElement.style.removeProperty('--lyrics-font-family');
    await desktopLyricsSet({ font_family: 'system-ui, sans-serif' });
  }
}

/** 从 CSS font-family 字符串（如 `"Microsoft YaHei", sans-serif`）提取裸字体名。 */
export function familyNameFromCss(css: string): string {
  const m = css.match(/^["']?([^"',]+)/);
  return m ? m[1].trim() : css.trim();
}

/**
 * 将系统/精选字体（非自定义文件）应用到主面板/全屏（lyrics store fontFamily）
 * 与桌面歌词窗口（desktop lyrics font_family）。系统字体无需注册 FontFace。
 * 用于整合后的「歌词字体」统一入口：选择内置字体系列或系统已安装字体时调用。
 */
export async function applyLyricsPreset(fontFamily: string): Promise<void> {
  useLyricsStore.getState().setFontFamily(fontFamily);
  document.documentElement.style.setProperty('--lyrics-font-family', fontFamily);
  await desktopLyricsSet({ font_family: fontFamily });
}