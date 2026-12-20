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

/** Set the user timeline offset (ms) applied to the loaded lyrics.
 *  Backend clamps to ±60000ms and resets to 0 on track change. */
export async function lyricsSetOffset(offsetMs: number): Promise<void> {
  return invoke('lyrics_set_offset', { offsetMs });
}

/** Get the current user timeline offset (ms). */
export async function lyricsGetOffset(): Promise<number> {
  return invoke('lyrics_get_offset');
}

/** Save the currently loaded lyrics to `{audio_stem}.lrc` in the same directory. */
export async function lyricsSaveToFile(audioPath: string): Promise<string> {
  return invoke('lyrics_save_to_file', { audioPath });
}

/** Set the cookie for a specific lyrics provider (empty string clears it). */
export async function lyricsSetCookie(provider: string, cookie: string): Promise<void> {
  return invoke('lyrics_set_cookie', { provider, cookie });
}

/** Get the cookie for a specific provider (empty string if not set). */
export async function lyricsGetCookie(provider: string): Promise<string> {
  return invoke('lyrics_get_cookie', { provider });
}

/** Check if a cookie is configured for the given provider. */
export async function lyricsHasCookie(provider: string): Promise<boolean> {
  return invoke('lyrics_has_cookie', { provider });
}

/** List all supported lyrics provider names. */
export async function lyricsListProviders(): Promise<string[]> {
  return invoke('lyrics_list_providers');
}
