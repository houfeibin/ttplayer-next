import { invoke } from '@tauri-apps/api/core';

/** Single track entry in the library (no cover art — lazy-loaded separately). */
export interface LibraryTrack {
  path: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  year?: number;
  track?: number;
  genre: string;
  durationMs?: number;
}

/** Aggregated album. `id` is stable across re-scans (composite key). */
export interface LibraryAlbum {
  id: string;
  title: string;
  albumArtist: string;
  year?: number;
  trackCount: number;
  paths: string[];
  coverPath: string;
}

/** Aggregated artist. `name` doubles as the unique id. */
export interface LibraryArtist {
  name: string;
  albumCount: number;
  trackCount: number;
  albumIds: string[];
  coverPath: string;
}

/** Aggregated genre. `name` doubles as the unique id. */
export interface LibraryGenre {
  name: string;
  albumCount: number;
  artistCount: number;
  albumIds: string[];
  artistNames: string[];
}

/** Top-level library container. */
export interface Library {
  version: number;
  scannedAt: number;
  scannedRoot: string;
  tracks: LibraryTrack[];
  albums: LibraryAlbum[];
  artists: LibraryArtist[];
  genres: LibraryGenre[];
}

/** Scan result summary (avoids re-shipping the whole library). */
export interface LibrarySummary {
  trackCount: number;
  albumCount: number;
  artistCount: number;
  genreCount: number;
  durationMs: number;
}

/** Status snapshot polled by the UI while a scan runs. */
export interface LibraryStatus {
  scanning: boolean;
  lastScan: number;
  trackCount: number;
}

/** Scan a folder tree and replace the in-memory library. */
export async function libraryScan(root: string): Promise<LibrarySummary> {
  return invoke('library_scan', { root });
}

/** Fetch the full library (cached client-side after first load). */
export async function libraryGet(): Promise<Library> {
  return invoke('library_get');
}

/** Lazy-load cover art for a single track path. Returns a data URL or null. */
export async function libraryGetCover(path: string): Promise<string | null> {
  return invoke('library_get_cover', { path });
}

/** Poll scan progress / status. */
export async function libraryGetStatus(): Promise<LibraryStatus> {
  return invoke('library_get_status');
}

/** Wipe the entire library (tracks / albums / artists / genres) and persist
 *  the empty state to `library.json`. Does NOT delete physical audio files —
 *  only the in-app index is cleared; re-scanning the same folder restores it. */
export async function libraryClear(): Promise<LibrarySummary> {
  return invoke('library_clear');
}

/** 媒体库自动更新开关（阶段 4.3）：目录变动后自动增量扫描。 */
export async function libraryWatchGetEnabled(): Promise<boolean> {
  return invoke('library_watch_get_enabled');
}

export async function libraryWatchSetEnabled(enabled: boolean): Promise<void> {
  return invoke('library_watch_set_enabled', { enabled });
}
