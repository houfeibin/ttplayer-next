import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LrcLine, LyricSearchResult } from '@/utils/ipc';
import { lyricsSetOffset } from '@/utils/ipc/lyrics';
import { logWarn } from '@/utils/logger';

export type LyricsTextAlign = 'left' | 'center' | 'right';

interface LyricsState {
  lines: LrcLine[];
  currentIndex: number | null;
  progress: number;
  hasLyrics: boolean;
  offset: number;
  onlineResults: LyricSearchResult[];
  isSearching: boolean;

  // Style config
  fontSize: number;
  lineHeight: number;
  activeColor: string;
  inactiveColor: string;
  fontFamily: string;
  textAlign: LyricsTextAlign;

  setLines: (lines: LrcLine[]) => void;
  setCurrentIndex: (index: number | null) => void;
  setProgress: (progress: number) => void;
  /** 原子更新 currentIndex 与 progress。index/progress 来自同一后端 tick，
   *  必须一次 set，避免原生 subscribe 捕获"index 已变但 progress 仍是上句末尾值"的
   *  中间态（否则桌面歌词会在切句瞬间整行误亮）。 */
  setTiming: (index: number | null, progress: number) => void;
  setHasLyrics: (has: boolean) => void;
  /** User-intent setter (wheel/drag): optimistic local update + backend push.
   *  The backend engine applies the offset on its next 20Hz tick, so the
   *  highlight and the desktop lyrics window preview in real time. */
  setOffset: (offset: number) => void;
  addOffset: (delta: number) => void;
  /** Backend-echo setter: local-only, never pushes IPC (avoids echo loop).
   *  Used by usePlayerEvents to mirror the backend value (e.g. the backend
   *  resets offset to 0 on track change). */
  syncOffset: (offset: number) => void;
  setOnlineResults: (results: LyricSearchResult[]) => void;
  setIsSearching: (searching: boolean) => void;
  setFontSize: (size: number) => void;
  setLineHeight: (height: number) => void;
  setActiveColor: (color: string) => void;
  setInactiveColor: (color: string) => void;
  setFontFamily: (family: string) => void;
  setTextAlign: (align: LyricsTextAlign) => void;
  clear: () => void;
}

export const useLyricsStore = create<LyricsState>()(
  persist(
    (set) => ({
      lines: [],
      currentIndex: null,
      progress: 0,
      hasLyrics: false,
      offset: 0,
      onlineResults: [],
      isSearching: false,

      // Default style
      fontSize: 14,
      lineHeight: 1.8,
      activeColor: 'var(--accent)',
      inactiveColor: '#666',
      fontFamily: 'system-ui, sans-serif',
      textAlign: 'center',

      setLines: (lines) => set({ lines, hasLyrics: lines.length > 0 }),
      setCurrentIndex: (currentIndex) => set({ currentIndex }),
      setProgress: (progress) => set({ progress }),
      setTiming: (currentIndex, progress) => set({ currentIndex, progress }),
      setHasLyrics: (has) => set({ hasLyrics: has }),
      setOffset: (offset) => {
        set({ offset });
        // 阶段 3.1: push to the backend engine so timing (and the desktop
        // lyrics window) actually shifts. Fire-and-forget — the 20Hz echo
        // (syncOffset) reconciles any clamping the backend applies.
        lyricsSetOffset(Math.round(offset)).catch((e) => logWarn('lyricsSetOffset', e));
      },
      addOffset: (delta) => {
        const next = useLyricsStore.getState().offset + delta;
        useLyricsStore.getState().setOffset(next);
      },
      syncOffset: (offset) => set({ offset }),
      setOnlineResults: (onlineResults) => set({ onlineResults }),
      setIsSearching: (isSearching) => set({ isSearching }),
      setFontSize: (fontSize) => set({ fontSize }),
      setLineHeight: (lineHeight) => set({ lineHeight }),
      setActiveColor: (activeColor) => set({ activeColor }),
      setInactiveColor: (inactiveColor) => set({ inactiveColor }),
      setFontFamily: (fontFamily) => set({ fontFamily }),
      setTextAlign: (textAlign) => set({ textAlign }),
      clear: () =>
        set({ lines: [], currentIndex: null, progress: 0, hasLyrics: false, onlineResults: [] }),
    }),
    {
      name: 'ttplayer:lyrics-style',
      // 仅持久化样式配置，运行时状态（歌词行、进度等）不持久化
      partialize: (s) => ({
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        activeColor: s.activeColor,
        inactiveColor: s.inactiveColor,
        fontFamily: s.fontFamily,
        textAlign: s.textAlign,
      }),
    },
  ),
);
