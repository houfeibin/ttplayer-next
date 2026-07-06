import { invoke } from '@tauri-apps/api/core';

export async function surroundSetWidth(width: number): Promise<void> {
  return invoke('surround_set_width', { width });
}

export async function surroundGetWidth(): Promise<number> {
  return invoke('surround_get_width');
}
