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
  /** Balance echo (阶段 2.2): -1.0 left .. +1.0 right. Omitted pre-0.5 backends. */
  balance?: number;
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
    /** User timeline offset echo (阶段 3.1). Omitted pre-0.5 backends. */
    offsetMs?: number;
  };
  /** 示波器 128 点 PCM 快照（阶段 4.4）。仅开关开启且播放中附加。 */
  scope?: number[];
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

// ――― 示波器（阶段 4.4） ―――

/** Enable/disable the oscilloscope payload field (default off). */
export async function scopeSetEnabled(enabled: boolean): Promise<void> {
  return invoke('scope_set_enabled', { enabled });
}

/** Get the oscilloscope enabled flag. */
export async function scopeGetEnabled(): Promise<boolean> {
  return invoke('scope_get_enabled');
}

// ――― Balance (阶段 2.2) ―――

/** Set balance: -1.0 = full left, 0.0 = center, +1.0 = full right. */
export async function setBalance(pan: number): Promise<void> {
  return invoke('balance_set', { pan });
}

/** Get the current balance (-1.0 .. +1.0). */
export async function getBalance(): Promise<number> {
  return invoke('balance_get');
}

// ――― Output devices (阶段 2.1) ―――

/** Names of all available output devices. */
export async function getOutputDevices(): Promise<string[]> {
  return invoke('player_get_output_devices');
}

/** Switch output device at runtime ("" = system default). Seamless while playing. */
export async function setOutputDevice(name: string): Promise<void> {
  return invoke('player_set_output_device', { name });
}

/** Name of the device the current output is bound to ("" = system default). */
export async function getCurrentOutputDevice(): Promise<string> {
  return invoke('player_get_current_output_device');
}
