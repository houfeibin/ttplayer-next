# 全屏播放器页面实现计划

## Context

用户需要一个风格参考千千静听全屏模式的音乐播放器全屏页面，包含歌词滚动、频谱可视化、皮肤切换、播放控制和点击定位等功能。当前代码库已有歌词系统（Rust LRC 解析 + 50ms 事件同步）、频谱组件（div 条形图）、皮肤系统（4 个内置皮肤 + CSS 变量注入）、播放控制（usePlaybackActions）。本方案复用这些现有系统，新增全屏视图组件。

**播放速度调节**：用户需求中提到"播放速度调节"，但当前后端（Rust audio pipeline）无 playback rate 控制，需修改 cpal/symphonia 层，属独立功能，**本次不实现**，全屏页面保留位置占位。

## 架构决策

**条件渲染**（非独立窗口），与 `miniMode` 模式一致：在 `MainPanel.tsx` 中 `if (miniMode) return` 之后添加 `if (fullscreenMode) return <FullscreenPlayer/>`。所有 hooks 在 early return 之前调用，直接复用 Zustand stores，无跨窗口 IPC 开销。

## 实现步骤

### 1. 添加 Tauri 全屏权限

**文件**: `src-tauri/capabilities/default.json`

在 `permissions` 数组中添加：
```json
"core:window:allow-set-fullscreen"
```

### 2. 创建 useFullscreenMode hook

**新文件**: `src/hooks/useFullscreenMode.ts`

封装 Tauri `setFullscreen(true/false)` + `fullscreenMode` state。
- `enterFullscreen()`: 调用 `win.setFullscreen(true)`，set state true
- `exitFullscreen()`: 调用 `win.setFullscreen(false)`，set state false
- 无需保存/恢复窗口尺寸（OS 全屏自动恢复）

### 3. 修改 MainPanel.tsx

**文件**: `src/components/MainPanel/MainPanel.tsx`

- 在 UI toggles 区域（第 49-57 行附近）添加 `const [fullscreenMode, setFullscreenMode] = useState(false)`
- 在 `if (miniMode) return` 之后（第 294 行后）添加：
  ```tsx
  if (fullscreenMode) return <FullscreenPlayer onExit={exitFullscreen} />
  ```
- 标题栏按钮区（第 326-334 行）添加全屏按钮 `⛶`，调用 `enterFullscreen`
- 从 `useFullscreenMode` hook 解构 `fullscreenMode`、`enterFullscreen`、`exitFullscreen`

### 4. 创建 FullscreenSpectrum 组件

**新文件**: `src/components/FullscreenPlayer/FullscreenSpectrum.tsx`

Canvas 渲染 64 条频谱柱，60fps RAF，从 `usePlayerStore.getState().spectrum` 直接读取（不触发 React 重渲染）。
- 非线性采样 `srcIdx = floor(t² × srcLen)`（复用 `Spectrum.tsx` 算法）
- dB 转换：`db = 20 * log10(max(raw, 1e-6))`，归一化 `(db + 60) / 60`
- 峰值衰减：上升时跟随，下降时 `× 0.85`（播放）/ `× 0.6`（暂停）
- 渐变填充：`createLinearGradient` 从 `--spectrum-bottom` 到 `--spectrum-top`
- 峰值线：独立衰减 `× 0.95`，比柱体慢
- `ResizeObserver` 响应式更新 canvas 物理像素（`width × devicePixelRatio`）
- `useSkinStore` 的 `currentSkinId` 作为 effect 依赖，皮肤切换时重新解析颜色

**参考**: `src/components/MainPanel/Spectrum.tsx` 的 `resolveColor` 函数和峰值衰减逻辑

### 5. 创建 FullscreenLyrics 组件

**新文件**: `src/components/FullscreenPlayer/FullscreenLyrics.tsx`

从 `useLyricsStore` 读取 `lines`、`currentIndex`、`progress`、`hasLyrics`。
- 大字体：`font-size: clamp(28px, 3.5vw, 48px)`，激活行 `clamp(32px, 4vw, 56px)`
- 激活行复用 `KaraokeLine` 组件做逐字高亮
- 滚动：`currentIndex` 变化时 `scrollIntoView({ behavior: 'smooth', block: 'center' })`
- 点击跳转：`onClick={() => seek(line.timeMs)}`，复用 `@/utils/ipc` 的 `seek`
- 滚轮调偏移：`addOffset(±500ms)`（复用 `useLyricsStore` 的 `addOffset`）
- 无歌词时居中显示 "♪ ♪ ♪"
- 过去行 `opacity: 0.15`，未来行 `opacity: 0.35`，激活行 `opacity: 1`

**参考**: `src/components/MainPanel/LyricsPanel.tsx` 的 click-to-seek 和 wheel 调偏移

### 6. 创建 FullscreenControls 组件

**新文件**: `src/components/FullscreenPlayer/FullscreenControls.tsx`

底部毛玻璃控制栏，接收 props：
- `onExit`: 退出全屏回调
- 播放控制复用 `usePlaybackActions`：`handlePlayPause`、`handlePrev`、`handleNext`、`handleProgressClick`、`handleVolumeChange`、`formatTime`、`progressPercent`
- 从 `usePlayerStore` 读取 `state`、`positionMs`、`durationMs`、`volume`

布局：
```
[━━━━━━━━━━ 进度条 ━━━━━━━━━━] 01:23 / 04:32
    [⏮]     [⏯ 56px 大圆]     [⏭]    [🔊━━]
                                              [⛶ 退出全屏] [🎨 皮肤]
```

皮肤切换器：点击 `🎨` 展开水平色块选择器，调用 `applySkin(skinId)`（从 `SkinProvider` 导出）。

### 7. 创建 FullscreenPlayer 主组件

**新文件**: `src/components/FullscreenPlayer/FullscreenPlayer.tsx`

接收 `onExit: () => void`。

布局结构：
```
┌────────────────────────────────────────────────┐
│ [退出全屏]                          [🎨 皮肤]   │  顶部浮层(hover显)
│                                                │
│  ┌──────────┐   ┌────────────────────────┐     │
│  │ 专辑封面  │   │                        │     │
│  │ (旋转)   │   │    歌词滚动区域         │     │
│  │          │   │  (大字 + 卡拉OK)        │     │
│  │ 歌曲标题  │   │                        │     │
│  │ 歌手     │   │                        │     │
│  └──────────┘   └────────────────────────┘     │
│                                                │
│  [频谱 Canvas - 底部全宽背景层]                  │
│  [━━━━━ 进度条 ━━━━━] 03:15 / 04:32            │
│  [⏮] [⏯] [⏭]           [🔊━━] [⛶] [🎨]       │
└────────────────────────────────────────────────┘
```

功能：
- 专辑封面旋转动画（`animation: spin 20s linear infinite`，播放时旋转，暂停时停止）
- 控制栏自动隐藏：鼠标静止 3 秒后 `opacity: 0; pointer-events: none`，移动恢复
- ESC 键退出全屏：`useEffect` 监听 keydown
- 无封面时显示 `♪` 占位 + accent 渐变背景

### 8. 创建 FullscreenPlayer.module.css

**新文件**: `src/components/FullscreenPlayer/FullscreenPlayer.module.css`

关键样式：
- `.fsPlayer`: `width: 100vw; height: 100vh; overflow: hidden; animation: fadeIn 0.3s ease`
- `.fsMain`: `flex: 1; display: flex; gap: 40px; padding: 40px 60px`
- `.fsAlbumSection`: `flex: 0 0 30%; display: flex; flex-direction: column; align-items: center; justify-content: center`
- `.fsAlbumCover`: `width: clamp(200px, 25vw, 320px); aspect-ratio: 1; border-radius: 50%; overflow: hidden; animation: spin 20s linear infinite`
- `.fsLyricsSection`: `flex: 1; overflow-y: auto; scroll-behavior: smooth; mask-image: linear-gradient(transparent, #000 15%, #000 85%, transparent)`
- `.fsSpectrumCanvas`: `position: absolute; bottom: 0; left: 0; width: 100%; height: 120px; z-index: 0; opacity: 0.6`
- `.fsControls`: `position: relative; z-index: 2; padding: 16px 40px; backdrop-filter: blur(20px); background: rgba(0,0,0,0.3); transition: opacity 0.4s`
- 所有颜色属性使用 CSS 变量（`--accent`、`--text-primary` 等），添加 `transition: color 0.4s, background 0.4s` 实现皮肤切换平滑过渡

## 边界情况

| 场景 | 处理 |
|------|------|
| 无歌词 | 居中显示 "♪ ♪ ♪" |
| 无封面 | 显示 ♪ 占位 + accent 渐变圆盘 |
| 暂停 | 封面停止旋转，频谱衰减至 0，控制栏不自动隐藏 |
| 空闲(Idle) | 播放按钮 disabled，进度条 0% |
| ESC 退出 | keydown 监听 ESC 调用 onExit |
| 切歌 | useLyricsLoader 已在 MainPanel hooks 区调用，自动加载新歌词 |

## 验证方式

1. `npx tsc --noEmit` 确认 0 TypeScript 错误
2. `npm run tauri dev` 启动应用
3. 标题栏点击全屏按钮 → 进入全屏，验证 OS 全屏 + 布局正确
4. 验证歌词滚动、点击歌词跳转、滚轮调偏移
5. 验证频谱动画 60fps 流畅
6. 验证皮肤切换平滑过渡（4 个内置皮肤循环切换）
7. 验证播放/暂停/上一首/下一首/进度条 seek/音量
8. ESC 键退出全屏，验证窗口恢复正常
9. 鼠标静止 3 秒后控制栏自动隐藏，移动恢复
10. 无歌词歌曲验证占位显示
