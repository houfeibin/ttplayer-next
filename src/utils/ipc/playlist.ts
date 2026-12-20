import { invoke } from '@tauri-apps/api/core';
import type { PlayMode } from '@/stores/playlist';

export interface PlaylistItem {
  path: string;
  format: string;
  /** Display name — set for CUE sub-tracks (sheet TITLE). Absent otherwise. */
  name?: string | null;
  /** Sub-track duration hint (CUE); absent for plain items with unknown length. */
  durationMs?: number | null;
}

export interface PlaylistData {
  items: PlaylistItem[];
  currentIndex: number;
}

export interface PlaylistMeta {
  index: number;
  name: string;
  item_count: number;
  current_index: number;
  play_mode: PlayMode;
}

export async function addFiles(paths: string[]): Promise<number> {
  return invoke('playlist_add_files', { paths });
}

export async function getPlaylist(): Promise<PlaylistData> {
  return invoke('playlist_get_items');
}

export async function playNext(): Promise<string | null> {
  return invoke('playlist_next');
}

export async function playPrev(): Promise<string | null> {
  return invoke('playlist_prev');
}

export async function playIndex(index: number): Promise<void> {
  return invoke('playlist_play_index', { index });
}

export async function clearPlaylist(): Promise<void> {
  return invoke('playlist_clear');
}

export async function removeTrack(index: number): Promise<void> {
  return invoke('playlist_remove', { index });
}

/** Move a track from `from` index to `to` index (reorder). */
export async function playlistMoveItem(from: number, to: number): Promise<void> {
  return invoke('playlist_move_item', { from, to });
}

/** Recursively scan a folder and add all audio files. Returns count added. */
export async function playlistAddFolder(folder: string): Promise<number> {
  return invoke('playlist_add_folder', { folder });
}

/** Get the current play mode (single/sequential/loop/loop_one/random). */
export async function playlistGetPlayMode(): Promise<string> {
  return invoke('playlist_get_play_mode');
}

/** Set the play mode. */
export async function playlistSetPlayMode(mode: string): Promise<void> {
  return invoke('playlist_set_play_mode', { mode });
}

// ── Multi-playlist management ──────────────────────────────────────────

/** Fetch metadata for all playlists plus the active index. */
export async function playlistListMeta(): Promise<{
  metas: PlaylistMeta[];
  activeIndex: number;
}> {
  const [metas, activeIndex] = await invoke<[PlaylistMeta[], number]>('playlist_list_meta');
  return { metas, activeIndex };
}

/** Create a new empty playlist and switch to it. Returns the new index. */
export async function playlistCreate(name: string): Promise<number> {
  return invoke('playlist_create', { name });
}

/** Switch the active playlist to `index`. */
export async function playlistSwitch(index: number): Promise<void> {
  return invoke('playlist_switch', { index });
}

/** Delete the playlist at `index`. Returns the new active index. */
export async function playlistDelete(index: number): Promise<number> {
  return invoke('playlist_delete', { index });
}

/** Rename the playlist at `index`. */
export async function playlistRename(index: number, name: string): Promise<void> {
  return invoke('playlist_rename', { index, name });
}
