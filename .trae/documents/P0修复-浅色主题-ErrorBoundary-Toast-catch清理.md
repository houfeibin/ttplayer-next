# P0 修复：浅色主题适配 + App ErrorBoundary + Toast 通知系统 + 静默 catch 清理

## Context

项目分析报告（见对话）识别出四项影响基本可用性的 P0 问题：

1. **浅色主题适配缺失**：后端 `skin.rs:610-651` 已为 light 主题注入了 `--bg-primary`/`--text-primary`/`--text-secondary` 等核心变量，但缺少 `--text-on-accent`（accent 背景上的白字）和 `--color-danger/success/warning` 语义色。前端 11 处 CSS 硬编码 `#fff`、5 处 tsx 内联红/绿/黄色不跟随主题。
2. **无 ErrorBoundary**：`App.tsx` 无错误边界，任一组件渲染抛错导致整应用白屏崩溃。
3. **无 Toast 通知系统**：所有错误仅 `console.warn/error`，用户对操作失败零感知。
4. **23 处静默 catch**：`.catch(() => {})` 吞掉错误，既无日志也无用户提示。

本计划按依赖顺序修复这四项，不引入新 npm 依赖，遵循项目现有 zustand + CSS Modules 模式。

## 文件清单

**新建（4 个）**
- `src/stores/toast.ts` — toast zustand store + `toast` 直调函数
- `src/components/Toast/ToastProvider.tsx` — 渲染队列、自动消失、hover 暂停
- `src/components/Toast/ToastProvider.module.css` — 4 类配色样式
- `src/components/ErrorBoundary.tsx` — class 组件 + 降级 UI

**修改（约 16 个）**
- `src/main.tsx` — 包裹 ErrorBoundary
- `crates/tt-core/src/skin.rs` — dark 块和 light 块各注入 4 个新变量
- 11 处 CSS：`CustomTitleBar.module.css`、`SkinSelector.module.css`、`FullscreenPlayer.css`、`MiniMode.module.css`、`SettingsPanel.module.css`、`MainPanel.module.css`
- 4 处 tsx 内联色：`SettingsPanel.tsx`(353/358/413)、`LyricsPanel.tsx`(135)
- 8 个文件的 23 处 catch：`useDesktopLyrics.ts`、`useOnlineLyricsSearch.ts`、`CustomTitleBar.tsx`、`SettingsPanel.tsx`、`MiniMode.tsx`、`SkinSelector.tsx`、`PlaylistPanel.tsx`、`MainPanel.tsx`

## 实施步骤

### 步骤 1：skin.rs 注入新变量（无前端依赖，先做）

在 `generate_css` 方法中：

**dark 块**（skin.rs:520，`--font-body: {fb};\n\` 之后追加）：
```
\x20 --text-on-accent: #ffffff;\n\
\x20 --color-danger: #f87171;\n\
\x20 --color-success: #34d399;\n\
\x20 --color-warning: #fbbf24;\n\
```

**light 块**（skin.rs:633，`--button-hover: #d8d8d8;` 之后追加）：
```
\x20 --text-on-accent: #ffffff;\n\
\x20 --color-danger: #dc2626;\n\
\x20 --color-success: #16a34a;\n\
\x20 --color-warning: #d97706;\n\
```
（light 下用更深色保证 4.5:1 对比度；`--text-on-accent` 两主题都用 `#fff`，因 accent 背景在两主题下都是彩色）

### 步骤 2：Toast 系统（catch 类型2 依赖它）

**`src/stores/toast.ts`** — zustand store + 直调 API：
- `ToastType = 'success'|'error'|'warn'|'info'`
- `useToastStore`：`toasts: ToastItem[]`、`push`、`dismiss`、`clear`
- `push` 内置去重：队列中已存在相同 type+message 则跳过（防连续点击堆积）
- 导出 `toast` 对象：`{ success/error/warn/info: (msg) => useToastStore.getState().push(...) }`，供事件回调和 `.catch` 中直调
- 导出 `useToast()` hook：用两个独立 selector 取 `push` 和 `dismiss`（避免 useShallow 版本依赖）
- 默认 duration 3000ms

**`src/components/Toast/ToastProvider.tsx`**：
- 订阅 `toasts` 数组渲染
- 每个 ToastRow 用 `useEffect` 启 `setTimeout(dismiss, duration)`，`onMouseEnter` clear、`onMouseLeave` 重启
- 容器 `role="status" aria-live="polite"`（无障碍）
- 在 `App.tsx` 顶层包裹（ThemeProvider 外层，确保所有子树可见）

**`src/components/Toast/ToastProvider.module.css`**：
- `.container` fixed 右上角 z-index 9999
- 4 类用 `var(--color-success/danger/warning, fallback)`，warn 用深色文字
- slideIn 动画

### 步骤 3：ErrorBoundary

**`src/components/ErrorBoundary.tsx`** — class 组件：
- `getDerivedStateFromError` 设错误状态
- `componentDidCatch` 调 `logError('ErrorBoundary', err)` + 打印 componentStack
- 降级 UI：居中卡片，显示错误 message + "重新加载"按钮（`location.reload()`），用内联样式（因崩溃时可能 CSS 也未加载）

**`src/main.tsx`** 改为：
```tsx
<React.StrictMode>
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
</React.StrictMode>
```
放 StrictMode 内、App 外，可捕获 ThemeProvider/SkinProvider 渲染期错误。

### 步骤 4：浅色主题颜色替换

**11 处 CSS `#fff`** → `var(--text-on-accent, #fff)`：
- `CustomTitleBar.module.css:58,63`（关闭按钮 hover/active）
- `SkinSelector.module.css:139,188`（删除按钮、打开目录按钮）
- `FullscreenPlayer.css:95`（border-color，激活指示器）
- `FullscreenPlayer.css:154`（album-placeholder）
- `MiniMode.module.css:150`（关闭按钮）
- `SettingsPanel.module.css:235,306`（序号、添加按钮）
- `MainPanel.module.css:119,164`（关闭按钮、封面占位）

**4 处 tsx 内联色** → `var(--color-danger/success/warning)`：
- `SettingsPanel.tsx:353` `'#f87171'` → `'var(--color-danger)'`
- `SettingsPanel.tsx:358` `'#34d399'` → `'var(--color-success)'`
- `SettingsPanel.tsx:413` `'#fbbf24'` → `'var(--color-warning)'`
- `LyricsPanel.tsx:135` `'#f87171'` → `'var(--color-danger)'`

注：`SettingsPanel.tsx:72` `font_color:'#a78bfa'` 是桌面歌词字体色用户设置项（独立窗口，不消费主题变量），保留不动。

### 步骤 5：23 处静默 catch 清理

每个文件顶部加 `import { logWarn } from '@/utils/logger';`（类型2 还需 `import { toast } from '@/stores/toast';`）。

**类型1（17 处，仅 logWarn）**：
```
useDesktopLyrics.ts:179,216,264,272,283,309
CustomTitleBar.tsx:25,27
SettingsPanel.tsx:579
MiniMode.tsx:27,29
SkinSelector.tsx:24
PlaylistPanel.tsx:119
MainPanel.tsx:98,100,189,246
```
模式：`.catch(err => logWarn('上下文', err))`

**类型2（5 处，logWarn + toast.error）**：
- `useDesktopLyrics.ts:232` → `toast.error('桌面歌词设置未能保存')`
- `CustomTitleBar.tsx:33` → `toast.error('窗口最小化失败')`
- `CustomTitleBar.tsx:37` → `toast.error('窗口最大化切换失败')`
- `CustomTitleBar.tsx:41` → `toast.error('窗口关闭失败')`
- `useOnlineLyricsSearch.ts:49` → 类型3，保留注释，改 `.catch(err => logWarn('在线歌词搜索', err))`

用 `toast` 直调（store API），不用 hook（回调外 hook 不可用）。

## 复用的现有工具

- `src/utils/logger.ts` 的 `logError`/`logWarn`/`logAndThrow` — catch 清理直接复用
- zustand store 模式（参考 `src/stores/player.ts`、`lyrics.ts`）— toast store 遵循同样写法
- `crates/tt-core/src/skin.rs` 的 `generate_css` 已有 dark/light 双块结构 — 仅追加变量行

## 验证方法

1. **Toast**：临时在某按钮 onClick 调 `toast.error('test')`，验证右上角出现、3s 消失、hover 暂停、连续点 5 次只显示 1 条（去重）
2. **ErrorBoundary**：临时在 MainPanel render 顶部插 `throw new Error('test')`，确认降级 UI + reload 按钮生效，console 有 `[TTPlayer] ErrorBoundary:` 日志
3. **主题**：Settings → 主题切 light/dark，对照 toast 4 色、accent 按钮白字、token 错误提示色、歌词加载警告色在两主题下对比度
4. **catch**：手动触发窗口最大化/最小化/桌面歌词保存等路径，观察 console warn 与 toast
5. **编译**：`npx tsc --noEmit` + `npx biome check src` + `cargo check -p tt-core` 全部通过
6. **回归**：浅色主题下逐项查看 CustomTitleBar、SkinSelector、MiniMode、SettingsPanel、FullscreenPlayer、MainPanel 的白字按钮在彩色背景上仍清晰

## 实施顺序

1. 步骤 1（skin.rs）— 无依赖
2. 步骤 2（Toast 系统）— catch 类型2 依赖
3. 步骤 3（ErrorBoundary）+ 步骤 4（颜色替换）— 可并行
4. 步骤 5（catch 清理）— 依赖 toast
5. 验证
