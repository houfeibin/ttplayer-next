import { invoke } from '@tauri-apps/api/core';

export interface LyricsUpdate {
  index: number | null;
  text: string;
  progress: number;
  totalLines: number;
  changed: boolean;
}

export interface LrcLine {
  timeMs: number;
  text: string;
  words?: { timeMs: number; text: string }[];
}

export interface LyricSearchResult {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  source: string;
}

export async function lyricsLoad(path: string): Promise<boolean> {
  return invoke('lyrics_load', { path });
}

export async function lyricsSearch(audioPath: string): Promise<string[]> {
  return invoke('lyrics_search', { audioPath });
}

export async function lyricsAutoLoad(audioPath: string): Promise<boolean> {
  return invoke('lyrics_auto_load', { audioPath });
}

export async function lyricsUpdate(positionMs: number): Promise<LyricsUpdate> {
  return invoke('lyrics_update', { positionMs });
}

export async function lyricsGetLines(): Promise<LrcLine[]> {
  return invoke('lyrics_get_lines');
}

export async function lyricsClear(): Promise<void> {
  return invoke('lyrics_clear');
}

export async function lyricsGetMetadata(): Promise<{
  hasLyrics: boolean;
  totalLines: number;
  currentIndex: number | null;
}> {
  return invoke('lyrics_get_metadata');
}

export async function lyricsSearchOnline(keyword: string): Promise<LyricSearchResult[]> {
  return invoke('lyrics_search_online', { keyword });
}

export async function lyricsLoadOnline(source: string, id: string): Promise<boolean> {
  return invoke('lyrics_load_online', { source, id });
}

/** Get the list of configured lyrics server URLs (in priority order). */
export async function lyricsGetServers(): Promise<string[]> {
  return invoke('lyrics_get_servers');
}

/**
 * Replace the lyrics server list.
 * Each entry must be a TTPlayer-compatible LRC server base URL.
 * Servers are queried in order with failover.
 * Returns the resulting (deduplicated, non-empty) server list.
 */
export async function lyricsSetServers(urls: string[]): Promise<string[]> {
  return invoke('lyrics_set_servers', { urls });
}

/** Save the currently loaded lyrics to `{audio_stem}.lrc` in the same directory. */
export async function lyricsSaveToFile(audioPath: string): Promise<string> {
  return invoke('lyrics_save_to_file', { audioPath });
}

/** Set the API token for online lyrics search. Validates and persists the token. */
export async function lyricsSetToken(token: string): Promise<string> {
  return invoke('lyrics_set_token', { token });
}

/** Get the current API token (empty string if not set). */
export async function lyricsGetToken(): Promise<string> {
  return invoke('lyrics_get_token');
}

/** Check if a token is currently configured. */
export async function lyricsHasToken(): Promise<boolean> {
  return invoke('lyrics_has_token');
}
