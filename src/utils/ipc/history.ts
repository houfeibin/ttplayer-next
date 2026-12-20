import { invoke } from '@tauri-apps/api/core';

/** One played-track record (阶段 4.2, persisted to history.json). */
export interface HistoryEntry {
  path: string;
  title: string;
  artist: string;
  /** Unix epoch ms when the record was written. */
  playedAt: number;
  /** How long the track was actually listened to (ms). */
  durationListenedMs: number;
}

/** Get recent play history (newest first, default limit 100). */
export async function historyGetRecent(limit?: number): Promise<HistoryEntry[]> {
  return invoke('history_get_recent', { limit: limit ?? null });
}

/** Clear the play history (genuinely empties the on-disk file). */
export async function historyClear(): Promise<void> {
  return invoke('history_clear');
}
