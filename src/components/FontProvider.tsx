import { listen } from '@tauri-apps/api/event';
import { useEffect } from 'react';
import { useFontsStore } from '@/stores/fonts';
import { applyLyricsFont, registerCustomFontFromPath } from '@/utils/fonts';
import type { FontSettings } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';

/**
 * FontProvider — 管理自定义字体：
 * 1. 启动时读取持久化配置，恢复全局界面字体与歌词字体。
 * 2. 全局界面字体注入 CSS 变量 `--font-body`（body 继承，强接管界面正文）。
 * 3. 歌词字体写入 lyrics store `fontFamily`（主/全屏）并同步桌面歌词窗口。
 * 4. 监听 `fonts-settings-changed` 实时生效（无需重启）。
 */
export default function FontProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let disposed = false;

    const applyGlobalFont = (family: string | null) => {
      if (!family) {
        document.documentElement.style.removeProperty('--font-body');
        return;
      }
      document.documentElement.style.setProperty('--font-body', `"${family}", "Microsoft YaHei", "Segoe UI", sans-serif`);
    };

    const apply = async () => {
      const settings = useFontsStore.getState().settings ?? (await useFontsStore.getState().loadSettings());
      const { global_font: global, lyrics_font: lyrics } = settings;

      // 全局界面字体：注册 + 注入 CSS 变量（失败不阻断歌词字体）
      if (global) {
        const ok = await registerCustomFontFromPath(global.family, global.path);
        if (ok) applyGlobalFont(global.family);
        else applyGlobalFont(null);
      } else {
        applyGlobalFont(null);
      }

      // 歌词字体：仅当配置了自定义"文件字体"时才应用（注册 + 写 store + 桌面）。
      // 若 lyrics_font 为 null，说明用户用的是系统/精选字体（选它时已通过
      // applyLyricsPreset 写入 lyrics store（localStorage）并同步桌面持久化），
      // 这里不再重置，避免覆盖用户已选的字体系列。
      if (lyrics) {
        await applyLyricsFont(lyrics);
      }
    };

    // 初始化：读配置 + 扫描候选
    (async () => {
      try {
        await useFontsStore.getState().loadSettings();
        if (disposed) return;
        await apply();
        void useFontsStore.getState().scan();
      } catch (e) {
        logWarn('字体初始化', e as Error);
      }
    })();

    // 设置变更实时生效
    const unlisten = listen<FontSettings>('fonts-settings-changed', async () => {
      try {
        await useFontsStore.getState().loadSettings();
        await apply();
      } catch (e) {
        logWarn('字体设置变更', e as Error);
      }
    });
    return () => {
      disposed = true;
      unlisten.then((fn) => fn());
    };
  }, []);

  return <>{children}</>;
}