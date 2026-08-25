import { invoke } from '@tauri-apps/api/core';

export async function readTags(path: string): Promise<Record<string, unknown>> {
  return invoke('tags_read', { path });
}

export async function tagsWrite(path: string, updates: Record<string, string>): Promise<void> {
  return invoke('tags_write', { path, updates });
}
