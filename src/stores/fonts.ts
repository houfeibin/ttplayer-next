import { create } from 'zustand';
import type { FontEntry, FontSettings } from '@/utils/ipc';
import { fontsGetSettings, fontsScan, fontsSetGlobal, fontsSetLyrics } from '@/utils/ipc';

interface FontsState {
  /** 扫描到的候选字体。 */
  avail: FontEntry[];
  /** 持久化字体配置。 */
  settings: FontSettings | null;
  /** 扫描是否进行中。 */
  scanning: boolean;

  scan: () => Promise<void>;
  loadSettings: () => Promise<FontSettings>;
  setGlobal: (family: string | null) => Promise<void>;
  setLyrics: (family: string | null) => Promise<void>;
  /** 已选中的字体 family（供选择器高亮）。 */
  selectedFamily: (target: 'global' | 'lyrics') => string | null;
}

export const useFontsStore = create<FontsState>((set, get) => ({
  avail: [],
  settings: null,
  scanning: false,

  scan: async () => {
    set({ scanning: true });
    try {
      const avail = await fontsScan();
      set({ avail });
    } finally {
      set({ scanning: false });
    }
  },

  loadSettings: async () => {
    const settings = await fontsGetSettings();
    set({ settings });
    return settings;
  },

  setGlobal: async (family) => {
    const settings = await fontsSetGlobal(family);
    set({ settings });
  },

  setLyrics: async (family) => {
    const settings = await fontsSetLyrics(family);
    set({ settings });
  },

  selectedFamily: (target) => {
    const s = get().settings;
    if (!s) return null;
    const sel = target === 'global' ? s.global_font : s.lyrics_font;
    return sel?.family ?? null;
  },
}));