import { create } from 'zustand';
import {
  getPlaylist,
  playlistCreate,
  playlistDelete,
  playlistListMeta,
  playlistRename,
  playlistSwitch,
  type PlaylistMeta,
} from '@/utils/ipc/playlist';
import { logWarn } from '@/utils/logger';

export interface PlaylistItem {
  path: string;
  format: string;
  name: string;
}

export type PlayMode = 'single' | 'sequential' | 'loop' | 'loop_one' | 'random';

interface PlaylistStore {
  items: PlaylistItem[];
  currentIndex: number;
  playMode: PlayMode;
  // Multi-playlist metadata for the tab bar.
  metas: PlaylistMeta[];
  activeIndex: number;

  setItems: (items: PlaylistItem[], currentIndex: number) => void;
  setCurrentIndex: (idx: number) => void;
  setPlayMode: (mode: PlayMode) => void;
  removeItem: (index: number) => void;
  moveItem: (from: number, to: number) => void;

  // Multi-playlist actions. Each one refreshes `metas` (+ items for the
  // active playlist) after the backend mutation succeeds.
  loadMetas: () => Promise<void>;
  createPlaylist: (name: string) => Promise<void>;
  switchPlaylist: (index: number) => Promise<void>;
  deletePlaylist: (index: number) => Promise<void>;
  renamePlaylist: (index: number, name: string) => Promise<void>;
}

/** Extract display name from path */
export function pathToName(path: string): string {
  const segs = path.split(/[/\\]/);
  const last = segs[segs.length - 1] ?? path;
  // strip extension
  const dot = last.lastIndexOf('.');
  return dot > 0 ? last.slice(0, dot) : last;
}

export const usePlaylistStore = create<PlaylistStore>((set, get) => ({
  items: [],
  currentIndex: -1,
  playMode: 'sequential',
  metas: [],
  activeIndex: 0,

  setItems: (items, currentIndex) => set({ items, currentIndex }),
  setCurrentIndex: (currentIndex) => set({ currentIndex }),
  setPlayMode: (playMode) => set({ playMode }),
  removeItem: (index) => set((s) => {
    const next = [...s.items];
    next.splice(index, 1);
    let ci = s.currentIndex;
    if (index < ci) ci--;
    else if (index === ci) ci = Math.min(ci, next.length - 1);
    return { items: next, currentIndex: next.length > 0 ? ci : -1 };
  }),
  moveItem: (from, to) => set((s) => {
    if (from < 0 || from >= s.items.length || to < 0 || to >= s.items.length || from === to) {
      return s;
    }
    const next = [...s.items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    // Track current index movement (mirror backend logic)
    let ci = s.currentIndex;
    if (ci === from) ci = to;
    else if (from < ci && to >= ci) ci--;
    else if (from > ci && to <= ci) ci++;
    return { items: next, currentIndex: ci };
  }),

  // ── Multi-playlist actions ──────────────────────────────────────────
  loadMetas: async () => {
    try {
      const { metas, activeIndex } = await playlistListMeta();
      // Refresh the active playlist's items/currentIndex alongside metadata.
      const pl = await getPlaylist();
      const items = (pl?.items ?? []).map((it) => ({
        path: it.path,
        format: it.format,
        name: pathToName(it.path),
      }));
      set({
        metas,
        activeIndex,
        items,
        currentIndex: pl?.currentIndex ?? -1,
        playMode: metas[activeIndex]?.play_mode ?? get().playMode,
      });
    } catch (e) {
      logWarn('playlist loadMetas', e);
    }
  },
  createPlaylist: async (name) => {
    await playlistCreate(name);
    await get().loadMetas();
  },
  switchPlaylist: async (index) => {
    await playlistSwitch(index);
    await get().loadMetas();
  },
  deletePlaylist: async (index) => {
    await playlistDelete(index);
    await get().loadMetas();
  },
  renamePlaylist: async (index, name) => {
    await playlistRename(index, name);
    await get().loadMetas();
  },
}));
