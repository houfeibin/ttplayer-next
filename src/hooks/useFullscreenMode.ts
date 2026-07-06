import { useState, useCallback } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * 封装 OS 级原生全屏切换。通过 Tauri 的 setFullscreen 实现，
 * 进入全屏时隐藏自定义标题栏，退出时恢复原始窗口状态。
 * 无需手动保存/恢复窗口尺寸——OS 全屏会自动恢复。
 */
export function useFullscreenMode() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const enterFullscreen = useCallback(async () => {
    const win = getCurrentWindow();
    await win.setFullscreen(true);
    setIsFullscreen(true);
  }, []);

  const exitFullscreen = useCallback(async () => {
    const win = getCurrentWindow();
    await win.setFullscreen(false);
    setIsFullscreen(false);
  }, []);

  return { isFullscreen, enterFullscreen, exitFullscreen };
}
