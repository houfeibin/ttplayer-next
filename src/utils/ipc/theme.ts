import { invoke } from '@tauri-apps/api/core';

export async function themeGetMode(): Promise<string> {
  return invoke('theme_get_mode');
}

export async function themeSetMode(mode: string): Promise<void> {
  return invoke('theme_set_mode', { mode });
}
