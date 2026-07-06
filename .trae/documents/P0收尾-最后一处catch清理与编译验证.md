# P0 修复收尾：最后一处 catch 清理 + 编译验证

## Summary

P0 三项修复（浅色主题适配、App ErrorBoundary + Toast 通知系统、静默 catch 清理）已在上一轮会话完成绝大部分工作。本计划仅覆盖**最后 1 处静默 catch 清理**与**全量编译验证**，完成后 P0 修复即全部交付。

## Current State Analysis

经实际文件核查（非仅依赖总结），以下工作已就位：

### ✅ 浅色主题适配（已完成）
- [skin.rs](file:///d:/ttplayer-next/crates/tt-core/src/skin.rs#L521-L524)：dark 块（L521-524）已注入 `--text-on-accent: #ffffff`、`--color-danger: #f87171`、`--color-success: #34d399`、`--color-warning: #fbbf24`
- [skin.rs](file:///d:/ttplayer-next/crates/tt-core/src/skin.rs#L638-L641)：light 块（L638-641）已注入 `--text-on-accent: #ffffff`、`--color-danger: #dc2626`、`--color-success: #16a34a`、`--color-warning: #d97706`（light 下用更深色保证 WCAG AA 对比度）
- 11 处 CSS `#fff` → `var(--text-on-accent, #fff)` 替换：CustomTitleBar / SkinSelector / FullscreenPlayer / MiniMode / SettingsPanel / MainPanel
- 4 处 tsx 内联色 → CSS 变量：SettingsPanel.tsx（`--color-danger/success/warning`）、LyricsPanel.tsx（`--color-danger`）

### ✅ Toast 通知系统（已完成）
- [toast.ts](file:///d:/ttplayer-next/src/stores/toast.ts)：zustand store + 直调 API（`toast.success/error/warn/info`），去重逻辑，`useToastStore.getState()` 模式可在 React 上下文外使用
- [ToastProvider.tsx](file:///d:/ttplayer-next/src/components/Toast/ToastProvider.tsx)：自动消失（duration 后 dismiss）+ hover 暂停（clear/restart），`role="status" aria-live="polite"`
- [ToastProvider.module.css](file:///d:/ttplayer-next/src/components/Toast/ToastProvider.module.css)：4 类配色用 `var(--color-success/danger/warning, fallback)`
- [App.tsx](file:///d:/ttplayer-next/src/App.tsx#L19)：`<ToastProvider />` 在 SkinProvider 内渲染

### ✅ ErrorBoundary（已完成）
- [ErrorBoundary.tsx](file:///d:/ttplayer-next/src/components/ErrorBoundary.tsx)：class 组件，`getDerivedStateFromError` + `componentDidCatch` 调 `logError`，降级 UI 含"重新加载"按钮（内联样式防 CSS 未加载）
- [main.tsx](file:///d:/ttplayer-next/src/main.tsx#L9-L11)：`<ErrorBoundary>` 包裹 `<App />`

### ✅ 静默 catch 清理（21/22 已完成）
- [logger.ts](file:///d:/ttplayer-next/src/utils/logger.ts)：提供 `logError` / `logWarn` / `logAndThrow`
- 已清理 7 个文件共 21 处：CustomTitleBar(5) / MiniMode(2) / MainPanel(4) / SkinSelector(1) / PlaylistPanel(1) / SettingsPanel(1) / useDesktopLyrics(7)

### 🔍 不需改动的 `catch { /* ignore */ }`（已核查）
以下 catch 经审查为合理的 best-effort 场景，已带注释说明意图，保留现状：
- [desktop-lyrics.tsx:179](file:///d:/ttplayer-next/src/desktop-lyrics.tsx#L179) — localStorage 几何解析失败，回退默认值
- [desktop-lyrics.tsx:301](file:///d:/ttplayer-next/src/desktop-lyrics.tsx#L301) — 100ms 鼠标轮询循环内 IPC 失败，继续轮询
- [desktop-lyrics.tsx:332](file:///d:/ttplayer-next/src/desktop-lyrics.tsx#L332) — 窗口移动/缩放时 localStorage 写失败，非关键
- [useDesktopLyrics.ts:142](file:///d:/ttplayer-next/src/hooks/useDesktopLyrics.ts#L142) / [:147](file:///d:/ttplayer-next/src/hooks/useDesktopLyrics.ts#L147) / [:244](file:///d:/ttplayer-next/src/hooks/useDesktopLyrics.ts#L244) — 同类 localStorage / IPC 回退
- [SkinSelector.tsx:32](file:///d:/ttplayer-next/src/components/SkinSelector.tsx#L32) — 字体回退

理由：这些 catch 处于热路径（轮询 / 高频 resize）或 localStorage 容错场景，转 `logWarn` 会刷屏；已有 `/* ignore */` 注释文档化意图，符合 P0 清理目标（"消除**未文档化**的静默 catch"）。

### ⏳ 唯一剩余：[useOnlineLyricsSearch.ts:49](file:///d:/ttplayer-next/src/hooks/useOnlineLyricsSearch.ts#L49)
```typescript
lyricsSaveToFile(currentFile)
  .then((savedPath) => console.log('[Lyrics] Saved to', savedPath))
  .catch(() => {}); // best-effort, ignore save errors
```
此 catch 需改为 `logWarn`：用户主动加载在线歌词后缓存落盘失败，属可定位的磁盘/权限问题，值得在 console 留痕（但不弹 toast——歌词已在内存中显示，不影响当前使用）。

## Proposed Changes

### Step 1：清理最后一处静默 catch

**文件**：[src/hooks/useOnlineLyricsSearch.ts](file:///d:/ttplayer-next/src/hooks/useOnlineLyricsSearch.ts)

**改动 A** — 添加 import（第 5 行后）：
```typescript
import { lyricsSearchOnline, lyricsLoadOnline, lyricsGetLines, lyricsSaveToFile } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
```

**改动 B** — 替换第 49 行：
```typescript
// before
.catch(() => {}); // best-effort, ignore save errors
// after
.catch(err => logWarn('歌词本地保存', err)); // best-effort, ignore save errors
```
保留 `// best-effort, ignore save errors` 注释以说明为何不弹 toast / 不向调用方抛错。

**不改动** 第 48 行的 `console.log('[Lyrics] Saved to', savedPath)`——这是成功路径日志，非 catch 清理范畴。

### Step 2：编译验证

依次运行（任一失败则定位并修复）：

1. **TypeScript 类型检查**：`npx tsc --noEmit`
   - 验证 toast.ts / ToastProvider.tsx / ErrorBoundary.tsx 类型正确，import 路径无误
   - 验证 useOnlineLyricsSearch.ts 新增 import 解析正确

2. **biome 代码检查**：`npx biome check src`
   - 验证无未使用变量 / 格式问题

3. **Rust 编译检查**：`cargo check -p tt-core`（在 `d:\ttplayer-next` 下）
   - 验证 skin.rs 新增 CSS 变量字符串拼接语法正确、无转义错误

### Step 3：冒烟测试（可选，若编译通过）

启动 dev server，快速验证：
- 应用能正常启动（ErrorBoundary 未触发降级 UI）
- 设置面板打开/关闭正常（Toast 系统已挂载）
- 切换浅色主题，确认 `--color-danger/success/warning` 在 SettingsPanel 错误/成功提示中正确渲染
- 触发一次在线歌词加载（若有 token），确认无控制台报错

> 若无法实际运行 UI，明确向用户说明"编译通过但未做运行时验证"。

## Assumptions & Decisions

1. **保留 `/* ignore */` 注释的 catch 不改**：经核查均为热路径或 localStorage 容错，转 logWarn 会刷屏，且已文档化。
2. **`useOnlineLyricsSearch.ts:49` 用 `logWarn` 而非 `toast.error`**：歌词落盘失败不影响当前已加载的歌词显示，弹 toast 会打扰用户；console 警告足够定位问题。
3. **保留第 48 行 `console.log`**：成功路径日志不在 P0 catch 清理范围内。
4. **编译验证三项全部执行**：tsc 验证 TS、biome 验证代码风格、cargo check 验证 Rust。三者覆盖前后端改动面。
5. **plan 文件独立于旧 plan**：旧 plan `P0修复-浅色主题-ErrorBoundary-Toast-catch清理.md` 覆盖全量工作，本 plan 仅覆盖收尾。

## Verification Steps

- [ ] `useOnlineLyricsSearch.ts` 第 49 行改为 `.catch(err => logWarn('歌词本地保存', err));`，第 5 行后新增 `import { logWarn } from '@/utils/logger';`
- [ ] `npx tsc --noEmit` 退出码 0
- [ ] `npx biome check src` 无 error
- [ ] `cargo check -p tt-core` 编译通过
- [ ] 向用户报告 P0 三项修复全部完成，附改动清单
