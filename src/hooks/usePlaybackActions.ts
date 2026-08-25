import { useCallback, useState } from 'react';
import { usePlayerStore } from '@/stores/player';
import {
  addFiles,
  openFileDialog,
  openFilesDialog,
  openFolderDialog,
  playFile,
  playlistAddFolder,
  setVolume,
} from '@/utils/ipc';

/**
 * File open, drag-drop, volume change, playlist double-click.
 *
 * 注意：进度条相关（positionMs/durationMs、handleProgressClick、formatTime、
 * progressPercent）已迁移到独立组件 `ProgressBar`，因为这两个字段每 50ms
 * 更新，若在此订阅会导致调用方（MainPanel）每 50ms 重渲染整棵 UI 树。
 * ProgressBar 内部自带高频订阅，本 hook 只保留低频操作。
 */
export function usePlaybackActions() {
  const storeSetVolume = usePlayerStore((s) => s.setVolume);
  const [dragFiles, setDragFiles] = useState(false);

  const handleOpenFile = useCallback(async () => {
    const path = await openFileDialog();
    if (path) {
      await addFiles([path]);
      await playFile(path);
    }
  }, []);

  /** 打开多选文件对话框并加入播放列表，自动播放首个。 */
  const handleOpenFiles = useCallback(async () => {
    const paths = await openFilesDialog();
    if (paths.length === 0) return;
    await addFiles(paths);
    await playFile(paths[0]);
  }, []);

  /** 打开文件夹对话框，递归扫描音频并加入播放列表，自动播放首个。 */
  const handleOpenFolder = useCallback(async () => {
    const folder = await openFolderDialog();
    if (!folder) return;
    const count = await playlistAddFolder(folder);
    if (count > 0) {
      // 读回播放列表取第一个（folder 可能扫描出多个，取首项播放）
      const { getPlaylist } = await import('@/utils/ipc');
      const pl = await getPlaylist();
      const firstPath = pl.items[0]?.path;
      if (firstPath) await playFile(firstPath);
    }
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragFiles(false);
    const files = Array.from(e.dataTransfer.files)
      .map((f) => (f as unknown as { path: string }).path)
      .filter(Boolean);
    if (files.length === 0) return;
    const count = await addFiles(files);
    if (count > 0) await playFile(files[0]);
  }, []);

  const handleVolumeChange = useCallback(
    async (vol: number) => {
      storeSetVolume(vol);
      await setVolume(vol);
    },
    [storeSetVolume, setVolume],
  );

  const handlePlaylistDblClick = useCallback(async (path: string) => {
    await playFile(path);
  }, []);

  return {
    dragFiles,
    setDragFiles,
    handleOpenFile,
    handleOpenFiles,
    handleOpenFolder,
    handleDrop,
    handleVolumeChange,
    handlePlaylistDblClick,
  };
}
