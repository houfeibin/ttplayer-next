# 水波纹全屏模式实现计划

## Context

用户需要在现有经典全屏模式基础上，新增一种 OS 级全屏模式，呈现类似 QQ 音乐的动态水波纹视觉效果。水波纹需根据音频的节奏、音量、频率实时响应，并支持用户自定义颜色、灵敏度、视觉强度等参数。现有全屏模式（频谱条+歌词）保留，两种模式可切换。

**无需任何后端/Rust 改动**：音频数据（64 频段频谱 + peak）已通过 50ms 事件推送到 `usePlayerStore`，前端 RAF 循环可直接读取。全屏权限 `core:window:allow-set-fullscreen` 已存在。

## 架构决策

- **模式并存**：`useFullscreenMode` 的 `fullscreenMode` 从 `boolean` 改为 `'classic' | 'ripple' | null`。新增 `switchFullscreenMode(mode)` 仅切换 React 子树，不触碰 OS 窗口（无闪烁）。两种模式顶部各有 🌊/📊 切换按钮。
- **全屏背景**：水波纹 Canvas 占据整个窗口 z-index 0，歌词和专辑封面浮在其上方。
- **2D 高度场波动方程**：经典 Hugo Elias 水面算法（拉普拉斯算子传播 + 阻尼衰减），物理真实，O(n) 复杂度。
- **零 React 重渲染**：所有音频/物理读取在 RAF 循环内通过 `usePlayerStore.getState()` 和 `useRippleSettings.getState()` 完成（复用 `FullscreenSpectrum.tsx` 已验证的模式）。

## 实现步骤

### 1. 创建 rippleSettings store

**新文件**: `src/stores/rippleSettings.ts`

zustand + persist 中间件，localStorage key `ttplayer:ripple-settings`。字段：
- `defaultFullscreenMode: 'classic' | 'ripple'`（默认 `'classic'`）
- `colorScheme: 'skin' | 'aurora' | 'sunset' | 'ocean' | 'neon'`（默认 `'skin'`）
- `sensitivity: number`（0.1-3.0，默认 1.0）— 节拍检测灵敏度
- `intensity: number`（0.1-2.0，默认 1.0）— 水滴振幅
- `gridScale: number`（0.5-1.5，默认 1.0）— 网格密度
- `damping: number`（0.98-0.999，默认 0.995）— 波纹持久度
- `ambientPulse: boolean`（默认 true）— 无节拍时按 BPM 自动滴落
- `showAlbum: boolean` / `showLyrics: boolean`（默认 true）

### 2. 创建 beatDetector 工具

**新文件**: `src/utils/beatDetector.ts`

纯 TS 类，无 React 依赖。
- `BassFluxDetector.detect(spectrum, sensitivity, now): { isBeat, flux, bassEnergy }`
- 低频能量 = 前 8 频段平均值（覆盖 ~20-200Hz）
- EMA 自适应阈值（~200 帧窗口），适应歌曲响度
- 节拍冷却 180ms（≈333 BPM 上限）
- `sensitivity` 映射到阈值除数：灵敏度越高→阈值越低→捕捉更多节拍
- 可选 BPM 估计：维护最近节拍时间戳环形缓冲，BPM = 60000/median(delta)

### 3. 修改 useFullscreenMode hook

**文件**: `src/hooks/useFullscreenMode.ts`

```typescript
export type FullscreenVisualMode = 'classic' | 'ripple';
const [fullscreenMode, setFullscreenMode] = useState<FullscreenVisualMode | null>(null);

const enterFullscreen = useCallback(async (mode?: FullscreenVisualMode) => {
  const win = getCurrentWindow();
  await win.setFullscreen(true);
  const resolved = mode ?? useRippleSettings.getState().defaultFullscreenMode;
  setFullscreenMode(resolved);
}, []);

const switchFullscreenMode = useCallback((mode: FullscreenVisualMode) => {
  setFullscreenMode(mode);  // 纯 React 状态切换，无 OS 调用
}, []);

const exitFullscreen = useCallback(async () => {
  const win = getCurrentWindow();
  await win.setFullscreen(false);
  setFullscreenMode(null);
}, []);
```

### 4. 修改 MainPanel.tsx 集成

**文件**: `src/components/MainPanel/MainPanel.tsx` 第 299 行

```tsx
if (fullscreenMode === 'ripple') {
  return <RippleFullscreen onExit={exitFullscreen} onSwitchMode={switchFullscreenMode} />;
}
if (fullscreenMode === 'classic') {
  return <FullscreenPlayer onExit={exitFullscreen} onSwitchMode={switchFullscreenMode} />;
}
```

### 5. 修改 FullscreenPlayer.tsx 添加模式切换

**文件**: `src/components/FullscreenPlayer/FullscreenPlayer.tsx`

- 新增 `onSwitchMode: (mode: FullscreenVisualMode) => void` prop
- 顶部栏添加 🌊 按钮，点击调用 `onSwitchMode('ripple')`

### 6. 创建 WaterRipple 组件（核心）

**新文件**: `src/components/FullscreenPlayer/WaterRipple.tsx`

遵循 `FullscreenSpectrum.tsx` 的 Canvas 模式（ResizeObserver + dpr + RAF + `[currentSkinId]` 依赖）。

**物理引擎**：
- 双缓冲 `Float32Array(W*H)`：`curBuf` 和 `prevBuf`
- 每帧波动方程：`new = (prev[x-1]+prev[x+1]+prev[y-1]+prev[y+1])/2 - cur; cur = new * damping`
- 边界：clamp 越界读取（自然反射）
- 网格分辨率：根据视口宽高比计算，上限 ~256×144（≈37k 格），由 `gridScale` 调节

**渲染（性能关键）**：
- 维护 grid 尺寸的 `ImageData`（147KB）
- 每帧将 height → RGBA 写入 `Uint8ClampedArray`（O(W*H*4) 字节写入）
- `putImageData` 到 grid 尺寸的离屏 canvas
- `drawImage(offscreen, 0, 0, cssW, cssH)` 上采样到主 canvas，浏览器双线性插值自动产生平滑水面效果（GPU 加速）
- 主 canvas dpr=1（模糊水面无需高 DPI，节省 4x 填充率）

**节拍→水滴映射**：
```typescript
const beat = detector.detect(spectrum, sensitivity, now);
if (beat.isBeat) {
  const radius = 3 + beat.bassEnergy * 8;
  const amplitude = beat.flux * intensity * DROP_AMP_SCALE;
  injectDrop(randomX, randomY, radius, amplitude);
}
```

**音量→亮度**：`brightness = 0.3 + spectrumPeak * 0.7`

**频率→颜色**：
- 低频 → 底色调
- 高频 → 顶色调 + 色相偏移（trebleEnergy * 0.3 混合第三色）

**颜色方案**：
- `'skin'` → `resolveColor('var(--spectrum-top/bottom)')`，随皮肤切换重新解析
- `'aurora'/'sunset'/'ocean'/'neon'` → 硬编码 `[lowRGB, highRGB]` 对

**暂停/空闲处理**：
- Playing: `damping = settings.damping`（0.995）
- Paused: `damping = 0.92`，停止注水滴
- Idle: `damping = 0.85`，快速收敛

### 7. 创建 RippleControls 参数面板

**新文件**: `src/components/FullscreenPlayer/RippleControls.tsx`

毛玻璃浮层（复用 `.fs-controls` 样式风格），包含：
- 颜色方案：5 个色块按钮（skin/aurora/sunset/ocean/neon）
- 灵敏度滑块（0.1-3.0）
- 强度滑块（0.1-2.0）
- 网格密度滑块（0.5-1.5）
- 持久度滑块（0.98-0.999，标签"波纹持久度"）
- 环境脉动开关
- 显示专辑/歌词开关

顶部栏 🎚 按钮切换显示。复用 3 秒鼠标静止自动隐藏逻辑。

### 8. 创建 RippleFullscreen 主容器

**新文件**: `src/components/FullscreenPlayer/RippleFullscreen.tsx`

布局：
```
┌────────────────────────────────────────────────┐
│ [✕ 退出] [📊 经典模式] [🎚 参数]    [🎨 皮肤]   │  顶部浮层
│                                                │
│  ┌──────────┐   ┌────────────────────────┐     │
│  │ 专辑封面  │   │                        │     │
│  │ (旋转)   │   │    歌词滚动区域         │     │  ← 浮在水波纹上方
│  │          │   │  (大字 + 卡拉OK)        │     │
│  │ 歌曲标题  │   │                        │     │
│  └──────────┘   └────────────────────────┘     │
│                                                │
│  [水波纹 Canvas - 全屏背景层 z-index 0]         │
│  [━━━━━ 进度条 ━━━━━] 03:15 / 04:32            │
│  [⏮] [⏯] [⏭]           [🔊━━]               │  ← 底部控制栏
└────────────────────────────────────────────────┘
```

- `WaterRipple` 绝对定位 z-index 0，占满全屏
- 主区域 z-index 2（专辑+歌词），复用 `FullscreenLyrics`
- 底部控制栏 z-index 5，复用 `FullscreenControls`
- `RippleControls` 浮层 z-index 15
- ESC 退出 + 鼠标静止 3 秒自动隐藏（复用 `FullscreenPlayer.tsx` 逻辑）

### 9. 创建 ripple.css

**新文件**: `src/components/FullscreenPlayer/ripple.css`

- `.ripple-player`: 100vw/100vh 容器
- `.ripple-bg`: 绝对定位全屏 canvas 容器
- `.ripple-controls-panel`: 毛玻璃参数面板
- `.ripple-color-swatch`: 颜色方案色块
- 所有颜色用 CSS 变量 + `transition: color 0.4s, background 0.4s` 实现皮肤切换平滑过渡

## 边界情况

| 场景 | 处理 |
|------|------|
| 暂停 | damping→0.92，停止注水滴，波纹 ~1 秒消散 |
| 空闲(Idle) | damping→0.85，快速收敛，无水滴 |
| 静音播放 | 无节拍；若 ambientPulse 开启且已知 BPM，按 BPM 自动滴落 |
| 窗口 resize | ResizeObserver 重算网格尺寸，重新分配缓冲，清空（波纹是瞬态的） |
| 皮肤切换 | `[currentSkinId]` 依赖重新解析颜色，缓冲保留 |
| 模式切换 | `switchFullscreenMode` 仅换 React 子树，卸载方 cleanup 取消 RAF，无 OS 调用无闪烁 |
| 高 DPI/4K | 网格固定尺寸，drawImage 上采样 GPU 加速，成本不变 |

## 性能目标

- 网格 256×144 = 36,864 格 × ~5 浮点运算 = ~184k flops/帧（可忽略）
- ImageData 写入 ~147KB/帧（缓存友好）
- `drawImage` 上采样 GPU 加速
- 节拍检测 O(8)/帧
- 目标：集成显卡（Intel UHD）60fps

## 验证方式

1. `npx tsc --noEmit` 确认 0 TypeScript 错误
2. `npm run tauri dev` 启动应用
3. 标题栏点击全屏按钮 → 进入经典全屏
4. 顶部点击 🌊 → 切换到水波纹全屏，验证无闪烁
5. 播放音乐 → 验证水波纹随节拍产生涟漪
6. 调整灵敏度/强度滑块 → 验证水滴响应变化
7. 切换颜色方案 → 验证颜色平滑过渡
8. 暂停 → 验证波纹消散
9. ESC 退出 → 验证窗口恢复正常
10. 鼠标静止 3 秒 → 验证控制栏自动隐藏
11. 切换皮肤 → 验证水波纹颜色跟随皮肤（colorScheme='skin' 时）
