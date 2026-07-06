import { invoke } from '@tauri-apps/api/core';

export async function crossfadeSetDuration(durationMs: number): Promise<void> {
  return invoke('crossfade_set_duration', { durationMs });
}

export async function crossfadeGetDuration(): Promise<number> {
  return invoke('crossfade_get_duration');
}

export async function crossfadeIsPending(): Promise<boolean> {
  return invoke('crossfade_is_pending');
}
