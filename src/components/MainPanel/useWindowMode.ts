import {
  availableMonitors,
  getCurrentWindow,
  LogicalSize,
  PhysicalPosition,
} from '@tauri-apps/api/window';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useFullscreenMode } from '@/hooks/useFullscreenMode';
import { logWarn } from '@/utils/logger';

/** 迷你模式窗口尺寸 */
export const MINI_W = 460;
export const MINI_H = 72;
/** localStorage key：与 MiniMode.tsx 共享，持久化迷你模式窗口物理坐标 */
export const MINI_POS_KEY = 'ttplayer:mini-mode-pos';

/**
 * 统一管理窗口模式：迷你模式 / OS 全屏 / 最大化状态与窗口控制按钮。
 * 进入/退出迷你模式时通过「先置 body 透明度为 0（内容不可见）→ 调整尺寸/位置 →
 * 渲染 → 淡入」完成切换。全程不 hide()/show() 窗口，保持 webview 持续合成，
 * 因此不会出现"重新显示窗口时先呈现空表面、再补内容"的闪现。
 */
export function useWindowMode() {
  const [miniMode, setMiniMode] = useState(false);
  const { isFullscreen, enterFullscreen, exitFullscreen } = useFullscreenMode();
  const [isMaximized, setIsMaximized] = useState(false);

  // 保存进入迷你模式前的窗口尺寸与位置，退出时据此恢复
  // 使用物理坐标（PhysicalPosition）确保多 DPI 环境下位置零误差恢复
  const normalStateRef = useRef<{ w: number; h: number; x: number; y: number } | null>(null);

  // Track window maximize state
  useEffect(() => {
    const win = getCurrentWindow();
    win
      .isMaximized()
      .then(setIsMaximized)
      .catch((err) => logWarn('窗口最大化状态', err));
    const unlisten = win.onResized(() => {
      win
        .isMaximized()
        .then(setIsMaximized)
        .catch((err) => logWarn('窗口最大化状态', err));
    });
    return () => {
      unlisten.then((fn: () => void) => fn());
    };
  }, []);

  const handleMinimize = () => getCurrentWindow().minimize();
  const handleMaximize = () => getCurrentWindow().toggleMaximize();
  const handleClose = () => getCurrentWindow().close();

  const enterMiniMode = useCallback(async () => {
    try {
      const win = getCurrentWindow();
      const size = await win.innerSize();
      const pos = await win.outerPosition();
      normalStateRef.current = { w: size.width, h: size.height, x: pos.x, y: pos.y };
      // 先取消最大化（如果在最大化状态），否则后续 setSize 可能无效
      if (await win.isMaximized()) {
        await win.unmaximize();
        await new Promise<void>((r) => setTimeout(r, 50));
      }

      // 先读取保存的位置（在隐藏窗口前完成所有读取操作）
      let targetPos: { x: number; y: number } | null = null;
      const saved = localStorage.getItem(MINI_POS_KEY);
      if (saved) {
        try {
          const { x, y } = JSON.parse(saved);
          // 多显示器边界检查：确认保存的位置仍在某个可用显示器范围内
          // 若 availableMonitors 权限未配置或调用失败，降级为不检查直接恢复
          let shouldRestore = true;
          try {
            const monitors = await availableMonitors();
            shouldRestore = monitors.some(
              (m) =>
                x >= m.position.x &&
                x < m.position.x + m.size.width &&
                y >= m.position.y &&
                y < m.position.y + m.size.height,
            );
          } catch {
            // availableMonitors 不可用（权限缺失或 API 未就绪），跳过边界检查
          }
          if (shouldRestore) targetPos = { x, y };
        } catch {
          // JSON 解析失败时忽略，使用当前位置
        }
      }

      // 设置 minSize/maxSize 约束
      await win.setMinSize(new LogicalSize(MINI_W, MINI_H));
      await win.setMaxSize(new LogicalSize(MINI_W, MINI_H));

      if (targetPos) {
        // 全程不 hide()/show()：保持 webview 持续合成，避免重新显示时"先空表面"。
        // 先把内容置为透明（html 背景为主题色），缩小/移动/渲染都在不可见状态下完成。
        document.body.style.opacity = '0';
        // 等待两次 rAF 确保浏览器完成 paint（内容已透明，仅剩主题底色）
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        await new Promise<void>((r) => requestAnimationFrame(() => r()));

        // 缩小到迷你尺寸并移动到保存位置（窗口可见但内容透明，用户看不到缩放/跳跃）
        await win.setSize(new LogicalSize(MINI_W, MINI_H));
        await win.setPosition(new PhysicalPosition(targetPos.x, targetPos.y));
        try {
          // 同步渲染 MiniMode（窗口保持可见，DOM 变更立即反映到合成表面）
          flushSync(() => {
            setMiniMode(true);
          });
          await win.setFocus();
          // 等待 MiniMode 绘制就绪后再展示
          if ('fonts' in document) {
            await document.fonts.ready.catch(() => {});
          }
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
          // 切换完成后直接展示内容（无淡入）
          document.body.style.opacity = '';
        } finally {
          // 兜底：确保内容可见
          document.body.style.opacity = '';
          document.body.style.transition = '';
        }
      } else {
        // 无保存的位置：内容透明后直接缩小，再淡入
        document.body.style.opacity = '0';
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        await win.setSize(new LogicalSize(MINI_W, MINI_H));
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        flushSync(() => {
          setMiniMode(true);
        });
        // 切换完成后直接展示内容（无淡入）
        document.body.style.opacity = '';
      }
    } catch (e) {
      console.error('enterMiniMode failed:', e);
    }
  }, []);

  const exitMiniMode = useCallback(async () => {
    try {
      const win = getCurrentWindow();
      await win.setResizable(true);
      // 先解除 max 约束，再将 min 设为很小值，避免当前窗口(460×72)小于新 min(520×480)
      // 触发 OS 强制扩容 → onResized → 再 setSize 的二次缩放链
      await win.setMaxSize(null);
      await win.setMinSize(null);
      const prev = normalStateRef.current || { w: 820, h: 620, x: 100, y: 100 };

      // 全程不 hide()/show()：保持 webview 持续合成，避免重新显示时"先空表面"。
      // 先把内容置为透明（html 背景为主题色），放大/移动/渲染都在不可见状态下完成。
      document.body.style.opacity = '0';
      // 等待两次 rAF 确保浏览器完成 paint（内容已透明，仅剩主题底色）
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      await new Promise<void>((r) => requestAnimationFrame(() => r()));

      // 放大到标准尺寸并复位位置（窗口可见但内容透明，用户看不到缩放/跳跃）
      // 注意：顶部已解除 min/max 约束，故此处可自由放大到 prev 尺寸。
      await win.setSize(new LogicalSize(prev.w, prev.h));
      await win.setPosition(new PhysicalPosition(prev.x, prev.y));

      try {
        // 恢复标准模式的最小尺寸约束（与 tauri.conf.json 一致）
        await win.setMinSize(new LogicalSize(520, 480));
        // 同步渲染 MainPanel（窗口保持可见，DOM 变更立即反映到合成表面）
        flushSync(() => {
          setMiniMode(false);
        });
        await win.setFocus();

        // 等待 MainPanel 真实绘制就绪后再淡入，避免"先见空白窗、内容后来闪出"：
        if ('fonts' in document) {
          await document.fonts.ready.catch(() => {});
        }

        // 封面等 <img>（多为 base64 data URL）的位图解码是异步的，
        // fonts.ready / rAF 都不会等它。用 img.decode() 确保每个图片在
        // 揭示前已完成解码、可被绘制，否则封面会在淡入过程中"闪现"出来。
        // allSettled 保证个别失败/慢图（如加载失败的懒加载图）不阻塞揭示。
        const imgs = Array.from(document.images);
        if (imgs.length > 0) {
          await Promise.allSettled(
            imgs.map((img) =>
              img.complete && img.naturalWidth > 0
                ? Promise.resolve()
                : img.decode().catch(() => undefined),
            ),
          );
        }

        // 等待若干帧确保 MainPanel 完成首绘
        for (let i = 0; i < 3; i++) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }

        // 切换完成后直接展示内容（无淡入）
        document.body.style.opacity = '';
      } finally {
        // 兜底：确保内容可见
        document.body.style.opacity = '';
        document.body.style.transition = '';
      }
    } catch (e) {
      console.error('exitMiniMode failed:', e);
    }
  }, []);

  return {
    miniMode,
    isFullscreen,
    isMaximized,
    enterFullscreen,
    exitFullscreen,
    enterMiniMode,
    exitMiniMode,
    handleMinimize,
    handleMaximize,
    handleClose,
  };
}
