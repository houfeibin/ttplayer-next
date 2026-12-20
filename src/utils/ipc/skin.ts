import { invoke } from '@tauri-apps/api/core';

export interface SkinInfo {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  isBuiltin: boolean;
  hasImages: boolean;
  /** 皮肤主色（accent），用于选择器色点展示 */
  accent: string;
}

export async function skinList(): Promise<SkinInfo[]> {
  return invoke('skin_list');
}

export async function skinGetCurrent(): Promise<string> {
  return invoke('skin_get_current');
}

export async function skinApply(skinId: string): Promise<string> {
  return invoke('skin_apply', { skinId });
}

export async function skinInstall(path: string): Promise<SkinInfo> {
  return invoke('skin_install', { path });
}

export async function skinGetDir(): Promise<string> {
  return invoke('skin_get_dir');
}

export async function skinDelete(skinId: string): Promise<void> {
  return invoke('skin_delete', { skinId });
}

export async function skinOpenDir(): Promise<void> {
  return invoke('skin_open_dir');
}
