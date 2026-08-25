import { create } from 'zustand';
import {
  type Library,
  type LibraryStatus,
  type LibrarySummary,
  libraryClear,
  libraryGet,
  libraryGetCover,
  libraryGetStatus,
  libraryScan,
} from '@/utils/ipc/library';
import { logWarn } from '@/utils/logger';

export type LibraryViewMode = 'album' | 'artist' | 'genre';
export type AlbumSortMode = 'date' | 'popularity' | 'alpha';
export type ArtistSortMode = 'fans' | 'alpha';

interface LibraryStore {
  library: Library | null;
  status: LibraryStatus | null;
  loading: boolean;
  scanning: boolean;
  error: string | null;

  viewMode: LibraryViewMode;
  searchQuery: string;
  albumSort: AlbumSortMode;
  artistSort: ArtistSortMode;

  selectedAlbumId: string | null;
  selectedArtistName: string | null;
  selectedGenreName: string | null;

  // In-memory cover cache: track path → data URL. Persists for the app
  // lifetime; cleared only on full reload. Avoids re-fetching covers the
  // user has already seen when scrolling back.
  coverCache: Map<string, string>;
  // Paths currently being fetched (prevents duplicate concurrent fetches
  // for the same cover when multiple cards mount at once).
  coverLoading: Set<string>;

  loadLibrary: () => Promise<void>;
  scanLibrary: (root: string) => Promise<LibrarySummary>;
  clearLibrary: () => Promise<LibrarySummary>;
  refreshStatus: () => Promise<void>;

  setViewMode: (mode: LibraryViewMode) => void;
  setSearchQuery: (q: string) => void;
  setAlbumSort: (mode: AlbumSortMode) => void;
  setArtistSort: (mode: ArtistSortMode) => void;

  selectAlbum: (id: string | null) => void;
  selectArtist: (name: string | null) => void;
  selectGenre: (name: string | null) => void;
  clearSelection: () => void;

  /** Returns the cached cover for a path, or null while fetching. Triggers
   * a fetch in the background if not cached. Components should re-render on
   * the `coverCache` version counter to pick up the loaded value. */
  getCover: (path: string) => string | null;
  /** Bumped whenever `coverCache` mutates, so subscribers can re-render
   * without deep-comparing the Map. */
  coverVersion: number;
}

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  library: null,
  status: null,
  loading: false,
  scanning: false,
  error: null,

  viewMode: 'album',
  searchQuery: '',
  albumSort: 'date',
  artistSort: 'fans',

  selectedAlbumId: null,
  selectedArtistName: null,
  selectedGenreName: null,

  coverCache: new Map(),
  coverLoading: new Set(),
  coverVersion: 0,

  loadLibrary: async () => {
    set({ loading: true, error: null });
    try {
      const [library, status] = await Promise.all([libraryGet(), libraryGetStatus()]);
      set({ library, status, loading: false });
    } catch (e) {
      logWarn('library load failed', e);
      set({ loading: false, error: String(e) });
    }
  },

  scanLibrary: async (root) => {
    set({ scanning: true, error: null });
    try {
      const summary = await libraryScan(root);
      // Reload the full library + status so the UI reflects the new state.
      const [library, status] = await Promise.all([libraryGet(), libraryGetStatus()]);
      // Clear cover cache: a re-scan may have changed file paths.
      set({
        library,
        status,
        scanning: false,
        coverCache: new Map(),
        coverLoading: new Set(),
        coverVersion: get().coverVersion + 1,
        selectedAlbumId: null,
        selectedArtistName: null,
        selectedGenreName: null,
      });
      return summary;
    } catch (e) {
      logWarn('library scan failed', e);
      set({ scanning: false, error: String(e) });
      throw e;
    }
  },

  clearLibrary: async () => {
    set({ error: null });
    try {
      const summary = await libraryClear();
      // Reload the (now empty) library + status so the UI reflects the wipe.
      const [library, status] = await Promise.all([libraryGet(), libraryGetStatus()]);
      // Cover cache is fully invalidated: every cached path belongs to a
      // track that no longer exists in the library.
      set({
        library,
        status,
        coverCache: new Map(),
        coverLoading: new Set(),
        coverVersion: get().coverVersion + 1,
        selectedAlbumId: null,
        selectedArtistName: null,
        selectedGenreName: null,
      });
      return summary;
    } catch (e) {
      logWarn('library clear failed', e);
      set({ error: String(e) });
      throw e;
    }
  },

  refreshStatus: async () => {
    try {
      const status = await libraryGetStatus();
      set({ status, scanning: status.scanning });
    } catch (e) {
      logWarn('library status refresh failed', e);
    }
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setAlbumSort: (albumSort) => set({ albumSort }),
  setArtistSort: (artistSort) => set({ artistSort }),

  selectAlbum: (selectedAlbumId) =>
    set({ selectedAlbumId, selectedArtistName: null, selectedGenreName: null }),
  selectArtist: (selectedArtistName) =>
    set({ selectedArtistName, selectedAlbumId: null, selectedGenreName: null }),
  selectGenre: (selectedGenreName) =>
    set({ selectedGenreName, selectedAlbumId: null, selectedArtistName: null }),
  clearSelection: () =>
    set({
      selectedAlbumId: null,
      selectedArtistName: null,
      selectedGenreName: null,
    }),

  getCover: (path) => {
    const cache = get().coverCache;
    const cached = cache.get(path);
    if (cached !== undefined) return cached;

    // Already fetching? Skip (caller will see null and re-render on version bump).
    if (get().coverLoading.has(path)) return null;

    set((s) => {
      const loading = new Set(s.coverLoading);
      loading.add(path);
      return { coverLoading: loading };
    });

    // Fire and forget — completion updates the cache + version.
    libraryGetCover(path)
      .then((dataUrl) => {
        set((s) => {
          const cache = new Map(s.coverCache);
          if (dataUrl) cache.set(path, dataUrl);
          // Cache the null too so we don't re-fetch for files with no cover.
          else cache.set(path, '');
          const loading = new Set(s.coverLoading);
          loading.delete(path);
          return { coverCache: cache, coverLoading: loading, coverVersion: s.coverVersion + 1 };
        });
      })
      .catch((e) => {
        logWarn('cover fetch failed', e);
        set((s) => {
          const loading = new Set(s.coverLoading);
          loading.delete(path);
          return { coverLoading: loading };
        });
      });
    return null;
  },
}));
