import { invoke } from '@tauri-apps/api/core';
import type { SongMetadata } from '@/stores/player';

export interface PlayerState {
  /** Numeric state code (tt_common PlaybackState::code()). */
  state: number;
  positionMs: number;
  durationMs: number;
  sampleRate: number;
  channels: number;
  volume: number;
  currentFile: string | null;
  metadata: SongMetadata | null;
  crossfadePending: boolean;
  spectrum: {
    bands: number[];
    peak: number;
  };
}

/** Playback error details emitted by the backend when decoding fails. */
export interface PlaybackError {
  /** Error category (snake_case): unknown_format, decoder_error, io_error, etc. */
  kind: string;
  /** Human-readable error message. */
  message: string;
  /** Path of the track that failed (null if no track was involved). */
  trackPath: string | null;
  /** Unix epoch timestamp (ms) when the error was recorded. */
  timestampMs: number;
}

/** Event payload shape emitted by backend every ~50ms (skipped while idle).
 *  `state` is the numeric PlaybackState code — map with PLAYER_STATE_CODES. */
export interface PlayerStateEvent {
  state: number;
  positionMs: number;
  durationMs: number;
  volume: number;
  currentFile: string | null;
  metadata: SongMetadata | null;
  crossfadePending: boolean;
  /** Present only while playing — omitted when idle/paused/stopped. */
  spectrum?: {
    bands: number[];
    peak: number;
  };
  /** Lyrics timing update (piggybacked so frontend doesn't poll). */
  lyrics?: {
    index: number | null;
    text: string;
    progress: number;
    totalLines: number;
    changed: boolean;
  };
  /** Playback error (null when no error). Persisted while the error state
   *  is active so the frontend can log details and auto-skip. */
  error?: PlaybackError | null;
}

export async function playFile(path: string): Promise<void> {
  return invoke('player_play', { path });
}

export async function togglePlayPause(): Promise<void> {
  return invoke('player_toggle');
}

export async function pause(): Promise<void> {
  return invoke('player_pause');
}

export async function stop(): Promise<void> {
  return invoke('player_stop');
}

export async function getState(): Promise<PlayerState> {
  return invoke('player_get_state');
}

export async function seek(positionMs: number): Promise<void> {
  return invoke('player_seek', { positionMs });
}

export async function setVolume(volume: number): Promise<void> {
  return invoke('player_set_volume', { volume });
}
