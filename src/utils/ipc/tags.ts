import { invoke } from '@tauri-apps/api/core';

export interface BatchTagView {
  path: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  year?: number;
  track?: number;
  genre: string;
  comment: string;
}

export interface BatchTagResult {
  ok: BatchTagView;
  err: string | null;
}

export interface BatchTagEdit {
  path: string;
  updates: Record<string, string>;
}

export async function readTags(path: string): Promise<Record<string, unknown>> {
  return invoke('tags_read', { path });
}

export async function tagsWrite(path: string, updates: Record<string, string>): Promise<void> {
  return invoke('tags_write', { path, updates });
}

export async function tagsReadBatch(paths: string[]): Promise<BatchTagResult[]> {
  return invoke('tags_read_batch', { paths });
}

export async function tagsWriteBatch(edits: BatchTagEdit[]): Promise<BatchTagResult[]> {
  return invoke('tags_write_batch', { edits });
}
