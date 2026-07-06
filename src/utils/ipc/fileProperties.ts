import { invoke } from '@tauri-apps/api/core';

export interface FileProperties {
  fileName: string;
  filePath: string;
  fileSize: number;
  fileSizeStr: string;
  format: string;
  formatExt: string;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  bitrate?: number;
  durationMs?: number;
  durationStr?: string;
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  year?: number;
  track?: number;
  genre?: string;
  comment?: string;
  hasCover: boolean;
  rgTrackGain?: number;
  rgAlbumGain?: number;
}

export async function fileGetProperties(path: string): Promise<FileProperties> {
  return invoke('file_get_properties', { path });
}
