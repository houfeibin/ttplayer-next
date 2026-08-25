import { open } from '@tauri-apps/plugin-dialog';

const AUDIO_EXTENSIONS = [
  'flac',
  'mp3',
  'wav',
  'ape',
  'tak',
  'ogg',
  'opus',
  'm4a',
  'aac',
  'alac',
  'wma',
  'mpc',
  'ac3',
  'dts',
  'mod',
  'xm',
  's3m',
  'it',
];

/** Open file dialog and return selected path */
export async function openFileDialog(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }],
  });
  return selected as string | null;
}

/** Open file dialog with multiple selection enabled. */
export async function openFilesDialog(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? (selected as string[]) : [selected as string];
}

/** Open folder dialog and return selected folder path (or null). */
export async function openFolderDialog(): Promise<string | null> {
  const selected = await open({ directory: true, multiple: false });
  return (selected as string | null) ?? null;
}
