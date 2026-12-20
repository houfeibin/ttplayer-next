import type { ReactNode } from 'react';

/**
 * 内置图标符号（SVG <symbol> 内容）。
 *
 * 设计说明：
 * - 采用运行时内联 `<symbol>` + `<use>` 引用，规避 CSP 限制与外链 SVG 跨域问题，
 *   一次注入、全局复用（方案 C stage 1）。
 * - 每个 symbol 使用 `viewBox="0 0 24 24"`，便于在 `<Icon>` 中统一缩放。
 * - 颜色统一用 `currentColor`，由调用处 CSS 着色（可随皮肤/图标颜色变量变化）。
 */
export const ICON_SYMBOLS: Record<string, ReactNode> = {
  // ── 播放控制（来自 ControlsBar 既有矢量，收敛进 Sprite）─
  prev: (
    <path
      d="M6 6h2v12H6z M18 6 L9 12 L18 18 Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  ),
  play: (
    <path
      d="M7 5 L17 12 L7 19 Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  ),
  pause: (
    <>
      <path
        d="M7 5a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 7 19h3a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 10.5 5H7z"
        fill="currentColor"
      />
      <path
        d="M14 5a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 14 19h3a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 17 5h-3z"
        fill="currentColor"
      />
    </>
  ),
  next: (
    <path
      d="M16 6h2v12h-2z M6 6 L15 12 L6 18 Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  ),
  // ── 通用工具类（已有 emoji 兜底，矢量待阶段二按需补齐）─
  volume: (
    <>
      {/* 喇叭身（实心）+ 声波（描边） */}
      <path d="M5 9.5v5h3.2l4.6 3.6V5.9L8.2 9.5H5z" fill="currentColor" />
      <path
        d="M17 9a5 5 0 010 6M19.3 6.2a8.6 8.6 0 010 11.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </>
  ),
  equalizer: (
    <>
      {/* 三滑块竖条：等高铁轨 + 不同高度的推子横线，突出“可调节”语义 */}
      <rect
        x="3.6"
        y="3.5"
        width="3.2"
        height="15.5"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect
        x="10.3"
        y="3.5"
        width="3.2"
        height="15.5"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect
        x="17"
        y="3.5"
        width="3.2"
        height="15.5"
        rx="1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect x="2.9" y="13.2" width="4.8" height="1.9" rx="0.95" fill="currentColor" />
      <rect x="9.6" y="7" width="4.8" height="1.9" rx="0.95" fill="currentColor" />
      <rect x="16.3" y="10.5" width="4.8" height="1.9" rx="0.95" fill="currentColor" />
    </>
  ),
  settings: (
    <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 4a8.5 8.5 0 0 0-.1-1.4l2-1.5-2-3.4-2.4 1a8 8 0 0 0-2.4-1.4L15.5 3h-4l-.5 2.3a8 8 0 0 0-2.4 1.4l-2.4-1-2 3.4 2 1.5a8.5 8.5 0 0 0 0 2.8l-2 1.5 2 3.4 2.4-1a8 8 0 0 0 2.4 1.4l.5 2.3h4l.5-2.3a8 8 0 0 0 2.4-1.4l2.4 1 2-3.4-2-1.5c.1-.4.1-.9.1-1.4z" />
  ),
  // ── 工具/功能（阶段一补充，实心可填色）─
  // 媒体库：背景卡片（半透明）+ 前景歌单卡片
  library: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" fill="currentColor" opacity="0.3" />
      <rect
        x="6.5"
        y="2"
        width="14"
        height="14"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M10 6h8M10 9h8M10 12h4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </>
  ),
  skin: (
    <path
      fillRule="evenodd"
      d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2v-.5c0-.6.4-1 1-1H19a3 3 0 0 0 3-3V12a10 10 0 0 0-10-10zm2.5 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM6 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm8.5 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM4.5 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"
    />
  ),
  fullscreen: (
    <>
      <path d="M4 4h6l-6 6z" />
      <path d="M20 4h-6l6 6z" />
      <path d="M4 20h6l-6-6z" />
      <path d="M20 20h-6l6-6z" />
    </>
  ),
  mini: (
    <>
      {/* 迷你模式：大窗 → 小窗 + 收缩箭头，表达“窗口缩小” */}
      <rect
        x="3"
        y="6"
        width="9.5"
        height="12"
        rx="1.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect
        x="16.5"
        y="10"
        width="5"
        height="6"
        rx="1.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M13.6 10l2.9 1.9-2.9 1.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  // 展开/还原迷你：与 mini 相反的镜像设计（同窗布局，箭头反向从小窗展开回大窗）
  miniExpand: (
    <>
      <rect x="3" y="6" width="9.5" height="12" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <rect x="16.5" y="10" width="5" height="6" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M15.4 10l-2.9 1.9 2.9 1.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  addFile: <path d="M12 3v10.55A4 4 0 1 0 14 18V7h4V3h-6z" />,
  addFiles: (
    <>
      <path d="M5 6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6z" />
      <path
        d="M9 9a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-1.5v-1.2H17a.8.8 0 0 0 .8-.8V9a.8.8 0 0 0-.8-.8h-6a.8.8 0 0 0-.8.8H9z"
        opacity="0.35"
      />
    </>
  ),
  addFolder: (
    <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h3.6c.4 0 .8.15 1.05.45L11 7.5h8A1.5 1.5 0 0 1 20.5 9v9A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z" />
  ),
  // ── 窗口控制（改为填充路径，避免依赖 stroke）──
  minimize: <rect x="5" y="11" width="14" height="2" rx="1" />,
  close: (
    <path d="M6.7 6l.7-.7 4.6 4.6 4.6-4.6.7.7-4.6 4.6 4.6 4.6-.7.7-4.6-4.6-4.6 4.6-.7-.7 4.6-4.6z" />
  ),
  // ── 播放模式（经路径 bbox 测量归一：视觉高度统一 16、居中 12×12）──
  playModeOrder: (
    <g transform="translate(1.64 0.38) scale(1.006)">
      <line
        x1="4"
        y1="5.5"
        x2="19"
        y2="5.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="4"
        y1="12"
        x2="19"
        y2="12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="4"
        y1="18.5"
        x2="19"
        y2="18.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M1.6 4.6l1.8 1.2-1.8 1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  ),
  // 列表循环：带缺口的圆环箭头
  playModeLoop: (
    <g transform="translate(1.56 1.46) scale(0.909)">
      <path
        d="M18.6 8A7.8 7.8 0 1019.1 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M18.6 4v4h-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  ),
  // QQ 音乐风格「随机播放」：一划连笔的圆润折线（测量归一，含放大呈实心粗细）
  playModeShuffle: (
    <g transform="translate(-5.35 -3.19) scale(1.082)">
      <path
        d="M20.767 20.44a.81.81 0 00.49-.183l2.58-2.174c.316-.266.316-.681 0-.955l-2.58-2.183a.81.81 0 00-.49-.183c-.415 0-.673.258-.673.673v1.245h-1.162c-.739 0-1.195-.233-1.718-.847l-1.527-1.801 1.527-1.81c.54-.63.946-.847 1.677-.847h1.203v1.279c0 .407.258.664.673.664a.801.801 0 00.49-.174l2.58-2.175c.316-.266.316-.69 0-.955l-2.58-2.183a.761.761 0 00-.49-.183c-.415 0-.673.258-.673.665v1.386h-1.212c-1.228 0-1.992.34-2.863 1.386l-1.412 1.668-1.469-1.751c-.805-.946-1.569-1.303-2.747-1.303H8.896c-.53 0-.896.348-.896.838s.365.838.896.838h1.437c.697 0 1.162.225 1.685.847l1.519 1.801-1.52 1.81c-.53.623-.954.847-1.643.847H8.896c-.53 0-.896.348-.896.838s.365.838.896.838h1.536c1.179 0 1.901-.356 2.706-1.303l1.478-1.751 1.444 1.718c.822.98 1.627 1.336 2.822 1.336h1.212v1.412c0 .415.258.672.673.672z"
        fill="currentColor"
      />
    </g>
  ),
  // 单曲循环 = 圆环箭头 + 中心「1」
  playModeLoopOne: (
    <g transform="translate(1.56 1.46) scale(0.909)">
      <path
        d="M18.6 8A7.8 7.8 0 1019.1 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M18.6 4v4h-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M11.9 8.3l-2 1.7v1.2l1.5-1.2v5.4h2.2v-1h-1.2V8.3z" fill="currentColor" />
    </g>
  ),
  // 单曲播放：音符落在一条轨道上
  playModeSingle: (
    <g transform="translate(0.36 0.61) scale(0.970)">
      <path d="M15.5 4.5V12a3.2 3.2 0 11-1.6-2.8V7l3.4-1.1z" fill="currentColor" />
      <line
        x1="5"
        y1="19"
        x2="19"
        y2="19"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>
  ),
  // ── 装饰/功能类 ──
  search: (
    <path d="M15.5 14h-.8l-.3-.3a6.5 6.5 0 1 0-.7.7l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
  ),
  mic: (
    <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
  ),
  monitor: (
    <>
      {/* 显示器 + 内部歌词线条 */}
      <rect
        x="3"
        y="4"
        width="18"
        height="12"
        rx="1.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M7.5 8.2h9M7.5 11.2h6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M9.2 19h5.6M12 16v3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  ),
  tag: (
    <path
      fillRule="evenodd"
      d="M3 5a1 1 0 0 1 1-1h7.6a1 1 0 0 1 .7.3l6.4 6.4a1.5 1.5 0 0 1 0 2.1l-6.3 6.3a1.5 1.5 0 0 1-2.1 0L3.3 12.3A1 1 0 0 1 3 11.6V5zm5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"
    />
  ),
  folder: (
    <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h3.6c.4 0 .8.15 1.05.45L11 7.5h8A1.5 1.5 0 0 1 20.5 9v9A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z" />
  ),
  trash: <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />,
  file: <path d="M6 3h8l4 4v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 0V7h4L13 3z" />,
  save: <path d="M7 3a2 2 0 0 0-2 2v16h14V7l-3-4H7zm1 11h8v2H8v-2zm0-10h6v6H8V4z" />,
  image: (
    <path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm16.5 2.5v-1.5h-17v13H6L5 8.5h15.5z" />
  ),
  refresh: (
    <path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6a5.9 5.9 0 0 1 4.22 1.78L13 11h7V4l-2.35 2.35z" />
  ),
  lock: (
    <path d="M6 16a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5H6v-5zm3-7V7a3 3 0 1 1 6 0v2h2V7a5 5 0 0 0-10 0v2h2z" />
  ),
  // ── 补充图标（docs/1.md 设计标准：极简几何 + currentColor；docs/方案C 附录 A 缺失项）──
  music: <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />,
  user: <path d="M12 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm-8 11a8 8 0 0 1 16 0h-2a6 6 0 0 0-12 0H4z" />,
  info: (
    <>
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z" />
      <path d="M11 7h2v2h-2V7zm0 3.5H12.5V16H11v-5.5z" />
    </>
  ),
  warning: (
    <>
      <path d="M12 3 1.5 20h21L12 3zm0 4.2 6.9 11.3H5.1L12 7.2z" />
      <path d="M11 10h2v5.5h-2V10zm0 7h2v1.5h-2V17z" />
    </>
  ),
  unlock: (
    <>
      <path d="M5 10h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" />
      <path d="M12 10V6c0-2.2-1.8-4-4-4S4 3.8 4 6h2c0-1.1.9-2 2-2s2 .9 2 2v4h4z" />
    </>
  ),
  themeDark: <path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z" />,
  themeLight: (
    <>
      <circle cx="12" cy="12" r="4.5" />
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <line x1="12" y1="3" x2="12" y2="6.5" />
        <line x1="12" y1="17.5" x2="12" y2="21" />
        <line x1="3" y1="12" x2="6.5" y2="12" />
        <line x1="17.5" y1="12" x2="21" y2="12" />
        <line x1="5.6" y1="5.6" x2="7.8" y2="7.8" />
        <line x1="16.2" y1="16.2" x2="18.4" y2="18.4" />
        <line x1="5.6" y1="18.4" x2="7.8" y2="16.2" />
        <line x1="16.2" y1="7.8" x2="18.4" y2="5.6" />
      </g>
    </>
  ),
  themeSystem: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M18.5 5.5a8 8 0 0 1-7.4 13.4A8 8 0 0 0 18.5 5.5z" opacity="0.35" />
    </>
  ),
  up: <path d="M12 6l6 7h-4v5h-4v-5H6l6-7z" />,
  down: <path d="M12 18l-6-7h4V6h4v5h4l-6 7z" />,
  playlist: <path d="M3 5h14v3H3V5zm0 5.5h11v3H3v-3zm0 5.5h9v3H3V16z" />,
  // 示波器正弦波（阶段 4.4）
  scope: (
    <path
      d="M2 12c2.5 0 2.5-6 5-6s2.5 12 5 12 2.5-12 5-12 2.5 6 5 6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  ),
  // 关闭可视化（眼睛加斜杠）
  eyeOff: (
    <>
      <path
        d="M3 3l18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7-.3.8-1 1.9-2.1 3M6.6 6.6C4 8.1 2.5 10.4 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.4 4.4-1.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M9.9 9.9a3 3 0 0 0 4.2 4.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
};
