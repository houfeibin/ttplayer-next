import { invoke } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLyricsStore } from '@/stores/lyrics';
import { toast } from '@/stores/toast';
import { logWarn } from '@/utils/logger';
import type { LyricsGeometry } from '@/utils/ipc/desktopLyrics';

interface DesktopLyricsApi {
  /** Toggle the desktop (always-on-top) lyrics window open/closed. */
  toggleDesktopLyrics: () => Promise<void>;
  /** Whether the desktop lyrics window is currently open. */
  desktopLyricsActive: boolean;
  /** Ref mirroring `desktopLyricsActive` for use in effects without re-subscribing. */
  desktopActiveRef: React.MutableRefObject<boolean>;
}

/**
 * When a line has no native word-level timings (standard LRC), synthesize
 * evenly-distributed word timings by splitting the text into segments.
 *
 * CJK characters are split individually; Latin words are kept whole.
 * The `progress` from the engine still tracks the real playback position,
 * so the word highlighting remains synced to the music.
 */
function synthesizeWords(
  text: string,
  lineTimeMs: number,
  nextLineTimeMs: number,
): { timeMs: number; text: string }[] {
  const duration = nextLineTimeMs - lineTimeMs;
  if (duration <= 0 || !text) return [];

  const segments: string[] = [];
  let buf = '';
  for (const ch of text) {
    const isCJK = /[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/.test(ch);
    if (isCJK) {
      if (buf) {
        segments.push(buf);
        buf = '';
      }
      segments.push(ch);
    } else if (ch === ' ') {
      if (buf) {
        segments.push(buf);
        buf = '';
      }
      segments.push(' ');
    } else {
      buf += ch;
    }
  }
  if (buf) segments.push(buf);

  if (segments.length === 0) return [];

  // 用 n+1 份分配，使最后一个字提前开始高亮，避免行尾来不及显示就跳行
  const step = duration / (segments.length + 1);
  return segments.map((seg, i) => ({
    timeMs: Math.round(lineTimeMs + i * step),
    text: seg,
  }));
}

/**
 * Build the lyrics-update payload for the desktop window.
 * Falls back to synthesized word timings when the LRC has no native
 * `<mm:ss.xx>` word-level tags, so karaoke mode works with any LRC file.
 *
 * **Double-line page-flip**: lines are grouped into pairs (0+1, 2+3, …).
 * The pair stays on screen until playback advances past both lines, then
 * flips to the next pair. Within a pair, the line being sung is highlighted
 * and the other is dimmed.
 */
function buildLyricsPayload(
  store: ReturnType<typeof useLyricsStore.getState>,
  idx: number | null,
  progress: number,
) {
  const currentLine = idx !== null ? store.lines[idx] : null;

  // Page-flip: group lines into pairs. pageStart is always even.
  // Even idx → current is left line; odd idx → current is right line.
  const pageStart = idx !== null ? Math.floor(idx / 2) * 2 : null;
  const leftLine = pageStart !== null ? store.lines[pageStart] : null;
  const rightLine = pageStart !== null ? store.lines[pageStart + 1] : null;
  const currentSide: 'left' | 'right' = idx !== null && idx % 2 === 1 ? 'right' : 'left';

  const text = leftLine?.text ?? '';
  const nextText = rightLine?.text ?? '';

  // Word timings always come from the line currently being sung
  let words = currentLine?.words;
  let isKaraoke = !!words;

  if (!words && currentLine && currentLine.text) {
    const nextIdx = (idx ?? 0) + 1;
    const nextTimeMs = store.lines[nextIdx]?.timeMs ?? currentLine.timeMs + 5000;
    const synthesized = synthesizeWords(currentLine.text, currentLine.timeMs, nextTimeMs);
    if (synthesized.length > 0) {
      words = synthesized;
      isKaraoke = true;
    }
  }

  return {
    text, // left line text
    nextText, // right line text
    currentSide, // which side is currently being sung
    index: idx,
    progress,
    isKaraoke,
    words,
    lineTimeMs: currentLine?.timeMs,
  };
}

/**
 * Owns the desktop lyrics window lifecycle and the forwarding of lyrics timing
 * updates to that window via the `lyrics-update` event.
 *
 * **Cross-window event delivery**: Tauri 2's `emit()` only fires listeners in
 * the *current* window. To reach the separate `lyrics-desktop` renderer we use
 * `emitTo('lyrics-desktop', ...)` which targets that webview explicitly.
 */

export function useDesktopLyrics(): DesktopLyricsApi {
  // 注意：不能响应式订阅整个 lyrics store。progress 每 50ms 更新一次，
  // 若在此订阅 progress，MainPanel（调用本 hook 的组件）会随之每 50ms
  // 重渲染整棵 UI 树——这是标准模式卡顿的来源之一。
  // 因此这里只响应式订阅低频的 hasLyrics；progress/currentIndex 的转发
  // 改为下方 useLyricsStore.subscribe 回调（原生订阅，不触发 React 渲染）。
  const hasLyrics = useLyricsStore((s) => s.hasLyrics);
  const desktopActiveRef = useRef(false);
  const desktopWindowRef = useRef<any>(null);
  // 标记应用正在关闭：onCloseRequested 时置 true，防止 tauri://destroyed 回调
  // 将 visible 持久化为 false（应用关闭时桌面歌词应保持 visible=true 以便下次恢复）
  const isAppClosingRef = useRef(false);
  const [desktopLyricsActive, setDesktopLyricsActive] = useState(false);

  // Forward lyrics timing to the desktop window.
  // 节流策略：currentIndex 变化时强制推送（歌词行切换需即时反馈），
  // progress 变化时节流到 ~8Hz（120ms 间隔），避免 20Hz 无节流 emitTo 导致
  // 桌面窗口 IPC 反序列化 + React 渲染积压引发界面冻结。
  //
  // 性能：使用 zustand 原生 subscribe（回调在 store 变更时执行，不触发
  // React 重渲染），替代原先响应式订阅整个 lyrics store 的 effect——
  // 保证 progress 每 50ms 更新不会波及 MainPanel 的渲染。
  const lastPushTimeRef = useRef(0);
  const lastIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const unsub = useLyricsStore.subscribe((state) => {
      if (!desktopActiveRef.current) return;

      // 新歌无歌词时发送空 payload，清空桌面歌词窗口残留的上一首歌词，
      // 触发桌面歌词组件的"♪ 暂无歌词 ♪"占位显示。
      if (!state.hasLyrics) {
        void emitTo('lyrics-desktop', 'lyrics-update', {
          text: '',
          nextText: '',
          currentSide: 'left',
          index: null,
          progress: 0,
          isKaraoke: false,
          words: undefined,
          lineTimeMs: undefined,
        }).catch((err) => logWarn('桌面歌词', err));
        return;
      }

      // currentIndex 变化时强制推送，不受节流限制
      const indexChanged = lastIndexRef.current !== state.currentIndex;
      if (indexChanged) {
        lastIndexRef.current = state.currentIndex;
        lastPushTimeRef.current = Date.now();
        void emitTo(
          'lyrics-desktop',
          'lyrics-update',
          buildLyricsPayload(state, state.currentIndex, state.progress),
        ).catch((e: unknown) => console.warn('[TTPlayer] lyrics emit:', e));
        return;
      }

      // progress 变化时节流推送（~8Hz = 120ms 间隔）
      const now = Date.now();
      if (now - lastPushTimeRef.current < 120) return;
      lastPushTimeRef.current = now;

      void emitTo(
        'lyrics-desktop',
        'lyrics-update',
        buildLyricsPayload(state, state.currentIndex, state.progress),
      ).catch((e: unknown) => console.warn('[TTPlayer] lyrics emit:', e));
    });
    return () => unsub();
  }, []);

  // Close the desktop lyrics window together with the main window. Without
  // this, closing the main window leaves the always-on-top lyrics window
  // orphaned on screen. We listen for the main window's close request and
  // tear down the child window in the same action.
  useEffect(() => {
    const mainWin = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void mainWin
      .onCloseRequested(() => {
        // 标记应用正在关闭，使 tauri://destroyed 回调不持久化 visible:false，
        // 从而保持 visible:true，下次启动自动恢复桌面歌词窗口。
        isAppClosingRef.current = true;
        if (desktopActiveRef.current && desktopWindowRef.current) {
          void desktopWindowRef.current.close().catch((err: unknown) => logWarn('桌面歌词', err));
          desktopWindowRef.current = null;
          desktopActiveRef.current = false;
          setDesktopLyricsActive(false);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  const toggleDesktopLyrics = useCallback(async () => {
    if (desktopActiveRef.current && desktopWindowRef.current) {
      desktopWindowRef.current.close();
      desktopWindowRef.current = null;
      desktopActiveRef.current = false;
      setDesktopLyricsActive(false);
      // 持久化关闭状态，下次启动不自动恢复
      void invoke('desktop_lyrics_set', { visible: false }).catch((err) => {
        logWarn('桌面歌词关闭状态保存', err);
        toast.error('桌面歌词设置未能保存');
      });
      return;
    }
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      // 若已存在残留的同名 webview（例如上一帧被冻住、destroyed 事件从未触发的
      // 旧窗口），直接 new WebviewWindow() 会抛 "already exists"，导致桌面歌词
      // 从此无法再打开。此处先销毁残留窗口，待其销毁（或超时兜底）后再重建。
      const existing = await WebviewWindow.getByLabel?.('lyrics-desktop');
      if (existing) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000);
          existing.once('tauri://destroyed', () => {
            clearTimeout(timer);
            resolve();
          });
          void existing.destroy();
        });
      }
      // 读取后端方向设置与持久化几何（desktop_lyrics_settings.json，跨会话可靠；
      // 曾用 localStorage，其数据目录在 TEMP 且异常退出不落盘，重启后几何丢失）
      let direction = 'horizontal';
      let saved: LyricsGeometry | null = null;
      try {
        const s = await invoke<{
          direction: string;
          geometry_horizontal?: LyricsGeometry | null;
          geometry_vertical?: LyricsGeometry | null;
        }>('desktop_lyrics_get');
        direction = s.direction || 'horizontal';
        saved = (direction === 'vertical' ? s.geometry_vertical : s.geometry_horizontal) ?? null;
      } catch {
        /* 默认 horizontal + 居中 */
      }
      const win = new WebviewWindow('lyrics-desktop', {
        url: '/lyrics-desktop.html',
        title: 'TTPlayer 歌词',
        width: saved?.width ?? 600,
        height: saved?.height ?? 160,
        x: saved?.x,
        y: saved?.y,
        alwaysOnTop: true,
        transparent: true,
        decorations: false,
        shadow: false,
        resizable: true,
        skipTaskbar: true,
        center: !saved,
      });
      await win.once('tauri://created', () => {
        desktopWindowRef.current = win;
        desktopActiveRef.current = true;
        setDesktopLyricsActive(true);
        // 持久化开启状态，下次启动自动恢复
        void invoke('desktop_lyrics_set', { visible: true }).catch((err) =>
          logWarn('桌面歌词', err),
        );

        // Immediately push the current line so the desktop window shows
        // something right away instead of "暂无歌词" until the next tick.
        if (hasLyrics) {
          const store = useLyricsStore.getState();
          const idx = store.currentIndex;
          void emitTo(
            'lyrics-desktop',
            'lyrics-update',
            buildLyricsPayload(store, idx, store.progress),
          ).catch((err) => logWarn('桌面歌词', err));
        }
      });
      // Listen for window close (close button, Alt+F4, etc.) to sync state
      await win.once('tauri://destroyed', () => {
        desktopWindowRef.current = null;
        desktopActiveRef.current = false;
        setDesktopLyricsActive(false);
        // 应用关闭导致的销毁不持久化 visible:false（保持 true 以便下次启动恢复）；
        // 仅用户主动关闭桌面歌词窗口时才持久化 false。
        if (!isAppClosingRef.current) {
          void invoke('desktop_lyrics_set', { visible: false }).catch((err) =>
            logWarn('桌面歌词', err),
          );
        }
      });
      await win.once('tauri://error', () => {
        desktopActiveRef.current = false;
        desktopWindowRef.current = null;
        setDesktopLyricsActive(false);
      });
    } catch (e) {
      // 极端兜底：若残留 webview 未能成功销毁、创建仍抛 "already exists"，
      // 则复用已存在的窗口并同步状态，保证桌面歌词功能不会就此打不开。
      try {
        const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const existing = await WebviewWindow.getByLabel?.('lyrics-desktop');
        if (existing) {
          desktopWindowRef.current = existing;
          desktopActiveRef.current = true;
          setDesktopLyricsActive(true);
          void invoke('desktop_lyrics_set', { visible: true }).catch((err) =>
            logWarn('桌面歌词', err),
          );
          if (hasLyrics) {
            const store = useLyricsStore.getState();
            void emitTo(
              'lyrics-desktop',
              'lyrics-update',
              buildLyricsPayload(store, store.currentIndex, store.progress),
            ).catch((err) => logWarn('桌面歌词', err));
            return;
          }
        }
      } catch {
        /* 复用失败则忽略 */
      }
      console.error('Failed to create desktop lyrics window:', e);
    }
  }, [hasLyrics]);

  // 应用启动时读取持久化的 visible 状态，若上次关闭时桌面歌词处于开启状态则自动恢复。
  // 使用 ref 存储 toggleDesktopLyrics 的最新引用，使 mount effect 只执行一次，
  // 不因 hasLyrics 变化而重复触发（避免每次歌词加载/清空都尝试恢复窗口）。
  const toggleRef = useRef(toggleDesktopLyrics);
  toggleRef.current = toggleDesktopLyrics;
  useEffect(() => {
    let cancelled = false;
    invoke<{ visible: boolean }>('desktop_lyrics_get')
      .then((settings) => {
        if (!cancelled && settings.visible && !desktopActiveRef.current) {
          void toggleRef.current();
        }
      })
      .catch((err) => logWarn('桌面歌词', err));
    return () => {
      cancelled = true;
    };
  }, []);

  return { toggleDesktopLyrics, desktopLyricsActive, desktopActiveRef };
}
