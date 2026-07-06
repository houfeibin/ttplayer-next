# P1 改进实施计划

## Context

P0 修复（浅色主题/ErrorBoundary/Toast/catch 清理）已交付。本计划覆盖 5 项 P1 改进，解决项目分析报告中识别的功能缺失与技术债：
- 多列表与拖拽排序（后端基建已就位但前端未暴露）
- 应用内键盘快捷键（仅 OS 级 Ctrl+Alt 存在，Space/←/→/Delete 全无）
- WCAG 可访问性（5 模态无焦点陷阱、~30 按钮缺 aria-label、多处硬编码色）
- 代码重复（getTextWidth/菜单样式/几何持久化各有 2-3 份副本）
- PlaylistPanel 性能（全 store 解构 + 无 memo，切歌触发整列表重渲染）

用户已确认：dnd-kit（含键盘 a11y）、多列表完整 CRUD、ipc 按域拆文件。

## 执行顺序（6 阶段，依赖驱动）

1. **去重**（纯重构，零行为变更，先做避免后续冲突）
2. **ipc 拆分**（模块搬运，为新 IPC 提供落点）
3. **PlaylistRow memo**（为 dnd-kit 提供可 memo 行）
4. **多列表 + dnd-kit 拖拽**（最大特性）
5. **键盘快捷键**（独立，UI 稳定后接入）
6. **WCAG 修复**（机械改动，放最后避免合并冲突）

---

## 阶段 1：代码去重

### 新建 utils

| 文件 | 导出 | 来源 |
|------|------|------|
| `src/utils/dom.ts` | `getTextWidth(text, font): number` | 取 `desktop-lyrics.tsx:159-165` 缓存版，丢弃 `MainPanel.tsx:275-288` 未缓存版 |
| `src/utils/menuStyles.ts` | `menuItemStyle / menuItemHoverStyle / menuItemActiveStyle` | 统一为 fontSize 13 / padding 8-12 / radius 8，合并 `MainPanel.tsx:65-84` 与 `PlaylistPanel.tsx:193-216` |
| `src/utils/geometry.ts` | `WindowGeometry` 接口、`loadDirectionalGeometry(dir): WindowGeometry \| null`、`saveDirectionalGeometry(dir, g): void` | 合并 `useDesktopLyrics.ts:121-148` 与 `desktop-lyrics.tsx:169-181`；保留对旧 `GEOMETRY_KEY` 的回退读以兼容旧数据 |
| `src/utils/colors.ts` | `resolveColor(varName): string` | 取 `Spectrum.tsx:9-21` |

### 修改

- `src/desktop-lyrics.tsx`：删内联 `getTextWidth`/`loadDirectionalGeometry`，line 329-331 内联 setItem 改 `saveDirectionalGeometry`
- `src/components/MainPanel/MainPanel.tsx`：删 `measure()`(275-288) 与内联 menu styles(65-84)，改 import
- `src/components/MainPanel/PlaylistPanel.tsx`：删内联 menu styles(193-216)，改 import
- `src/hooks/useDesktopLyrics.ts`：删 `GEOMETRY_KEY*`/`loadGeometry`/`saveGeometry`(121-148)。**注意**：`saveGeometry` 是死代码（全仓库无调用），实际保存发生在 `desktop-lyrics.tsx`，故无行为变更
- `src/components/Visualizer/Spectrum.tsx`：删内联 `resolveColor`，改 import

---

## 阶段 2：ipc.ts 按域拆分

### 新建 `src/utils/ipc/` 目录

文件：`index.ts`（聚合 `export * from './player'` 等）、`player.ts`、`playlist.ts`、`lyrics.ts`、`skin.ts`、`theme.ts`、`desktopLyrics.ts`、`tags.ts`、`eq.ts`、`surround.ts`、`crossfade.ts`、`fileProperties.ts`、`dialog.ts`。共享类型（`PlayerState`/`PlaylistItem`/`LrcLine`/`SkinInfo` 等）放 `index.ts` 或 `types.ts`。

### 修改

- 删除 `src/utils/ipc.ts`
- tsconfig 已配 `@/* → ./src/*`，TS 自动解析 `@/utils/ipc` 为 `src/utils/ipc/index.ts`，**所有现有 import 路径无需改动**
- Grep 核对无 `from './ipc'` 相对路径绕过 index

### 风险

类型重名冲突（如多处 `PlaylistItem`）——统一保留 `playlist.ts` 版本。

---

## 阶段 3：PlaylistRow memo + store selector

### 新建 `src/components/MainPanel/PlaylistRow.tsx`

```tsx
interface Props {
  item: PlaylistItem; index: number; isCurrent: boolean; isChecked: boolean;
  isSelectMode: boolean;
  onPlay: (i: number) => void; onRemove: (i: number) => void;
  onMoveUp: (i: number) => void; onMoveDown: (i: number) => void;
  onToggleCheck: (path: string) => void;
}
export default React.memo(PlaylistRow, (a, b) =>
  a.item.path === b.item.path && a.index === b.index && a.isCurrent === b.isCurrent
  && a.isChecked === b.isChecked && a.isSelectMode === b.isSelectMode);
```
回调假定稳定（父层 `useCallback`）。

### 修改 `PlaylistPanel.tsx`

- 行 26 整 store 解构改为 `useShallow`（`zustand/react/shallow`，zustand 5 支持）：
  ```ts
  const { items, currentIndex, playMode, removeItem, moveItem, setPlayMode } =
    usePlaylistStore(useShallow((s) => ({ items: s.items, currentIndex: s.currentIndex, playMode: s.playMode, removeItem: s.removeItem, moveItem: s.moveItem, setPlayMode: s.setPlayMode })));
  ```
- `items.map` 改为 `<PlaylistRow .../>`，所有 handler 用 `useCallback`

### 风险

回调若每次新建击穿 memo —— 全部 `useCallback` 且依赖稳定。无虚拟化，超大列表仍可能慢，本次不引入 react-window。

---

## 阶段 4：多列表 + dnd-kit 拖拽

### 4a. Rust 后端

`PlaylistManager`（`crates/tt-playlist/src/lib.rs:238`）已有 `playlists/active_index/active/active_mut/save`。新增方法：
- `list_meta(&self) -> Vec<PlaylistMeta>`（id/name/item_count/current_index/play_mode）+ `active_index`
- `create(&mut self, name) -> usize`
- `switch(&mut self, index) -> Result`
- `delete(&mut self, index) -> Result`（剩 1 个时拒绝）
- `rename(&mut self, index, name)`

新 Tauri 命令（`src-tauri/src/commands/playlist.rs`）：`playlist_list_meta`、`playlist_create`、`playlist_switch`、`playlist_delete`、`playlist_rename`，注册到 `src-tauri/src/lib.rs` invoke_handler。**不新增 `playlist_move_range`** —— dnd-kit 单条拖拽复用现有 `playlist_move_item`。

### 4b. IPC 包装（`src/utils/ipc/playlist.ts`）

新增 `playlistListMeta/Create/Switch/Delete/Rename`。

### 4c. Store 扩展（`src/stores/playlist.ts`）

新字段：`playlists: PlaylistMeta[]`、`activeIndex: number`。新 actions：`setPlaylists`、`createPlaylist`、`switchPlaylist`、`deletePlaylist`、`renamePlaylist`。`items/currentIndex/playMode` 仍代表当前激活列表视图。

### 4d. UI

- 新建 `src/components/MainPanel/PlaylistTabs.tsx`：tab 栏（名称 + ✕ 删除 + 末尾 + 新建），双击 tab 进入 rename input。渲染于 `PlaylistPanel` header
- dnd-kit 集成（`PlaylistPanel.tsx`）：
  - 依赖：`@dnd-kit/core`、`@dnd-kit/sortable`、`@dnd-kit/utilities`
  - **React 19 兼容风险**：peerDep 默认 React 16-18，装时可能需 `--legacy-peer-deps`，装后 `npm ls` 验证无冲突
  - `<DndContext sensors={[PointerSensor, KeyboardSensor]} collisionDetection={closestCenter} onDragEnd={...}>` + `<SortableContext items={items.map(i=>i.path)} strategy={verticalListSortingStrategy}>`
  - `PlaylistRow` 内 `useSortable({ id: item.path })`，`CSS.Transform.toString(transform)` 应用到 style
  - `onDragEnd`：`active.id`/`over.id` 找 from/to 索引 → `moveItem(from,to)` + `playlistMoveItem(from,to)`
  - `KeyboardSensor` + `sortableKeyboardCoordinates` 提供键盘拖拽（Space 拾起/方向键移动/Enter 落下），与阶段 5 协同满足 WCAG

### 风险

- 多列表切换后需重新拉 `playlist_get_items` + `playlist_get_play_mode` 对齐状态
- 删除非空列表前端弹确认
- 保持现有乐观更新策略，不引入回滚

---

## 阶段 5：键盘快捷键

### 新建 `src/hooks/useAppKeyboard.ts`

- 挂载于 `src/App.tsx` 根（单次）
- 单个 `window.addEventListener('keydown', handler)`
- **焦点过滤**：`e.target` 为 `INPUT/TEXTAREA/[contenteditable]/SELECT` 时，跳过除 Escape 外所有快捷键
- 键位映射：
  - `Space` → `handlePlayPause`（复用 `useHotkeys` handler，`preventDefault()` 抑制滚动/按钮激活）
  - `ArrowRight/Left` → seek ±5s（调 `seek` IPC）
  - `ArrowUp/Down` → 音量 ±5
  - `MediaTrackNext/Prev` → next/prev
  - `M` → 静音切换
- Escape：不在此 hook 处理 —— 各 Modal 自行处理（见阶段 6）

### 不迁移

- `FullscreenPlayer.tsx:32-40` Escape 保留（局部行为）
- `SettingsPanel.tsx:330` / `LyricsPanel.tsx:126` Enter 保留（输入框内，焦点过滤天然不冲突）
- `useHotkeys.ts` OS 全局快捷键路由不变

### 风险

- Space 在按钮聚焦时触发 click —— handler 内 `preventDefault()`

---

## 阶段 6：WCAG 修复

### 6a. aria-label 补齐（机械）

仅靠 `title` 的图标按钮加 `aria-label`（取 title 值或更语义化文案）：
- `MiniMode.tsx`（7 处）、`MainPanel.tsx`（titlebar 5 + control 3 + status 4 = 12 处）、`LyricsPanel.tsx`（4 处）、`FullscreenControls.tsx`（5 处）、`PlaylistPanel.tsx`（4 处）、`Equalizer.tsx`（1 处）
- 5 个 Modal 的关闭 ✕ 按钮加 `aria-label="关闭"`

### 6b. Modal 焦点陷阱

- 新建 `src/hooks/useFocusTrap.ts`：接收 container ref，Tab/Shift+Tab 在首末可聚焦元素间循环；挂载记录 `document.activeElement`，卸载还原焦点
- 新建 `src/hooks/useEscapeClose.ts`（或合并入上）：Escape 触发 onClose
- 改造 5 个 Modal（`SettingsPanel`/`FilePropertiesDialog`/`FormatConverter`/`TagEditor`/`BatchTagEditor`）：
  - 加 `role="dialog" aria-modal="true" aria-labelledby={titleId}`
  - 挂载 `useFocusTrap(contentRef, onClose)` + `useEscapeClose(onClose)`
  - overlay onClick 保留现有 onClose
  - **不重构 JSX 结构**（避免布局风险），仅注入 hook + 属性

### 6c. 对比度

- `src/stores/lyrics.ts:56` `inactiveColor: '#666'` → 新增 CSS 变量 `--lyrics-inactive`，在 `skin.rs` dark/light 块分别注入达 AA 的色值（dark 用 `rgba(255,255,255,0.5)`，light 用 `#666666` 已达 5.04:1）
- 硬编码色替换为 P0 已定义变量：
  - `MiniMode.tsx:275 #E94560`、`desktop-lyrics.tsx:928 rgba(239,68,68,0.85)`、`CustomTitleBar.module.css:57,62 #e81123/#c50f1f` → `var(--color-danger)`
  - `FormatConverter.module.css` / `BatchTagEditor.module.css` / `FilePropertiesDialog.module.css` 的 `#ef4444`/`#22c55e` → `var(--color-danger)`/`var(--color-success)`
  - `ErrorBoundary.tsx` 硬编码 → CSS 变量（降级 UI 需内联，用 `var(--color-danger)` 等）

---

## 关键文件清单

**新建**：
- `src/utils/dom.ts`、`src/utils/menuStyles.ts`、`src/utils/geometry.ts`、`src/utils/colors.ts`
- `src/utils/ipc/` 目录（~13 文件）
- `src/components/MainPanel/PlaylistRow.tsx`、`src/components/MainPanel/PlaylistTabs.tsx`
- `src/hooks/useAppKeyboard.ts`、`src/hooks/useFocusTrap.ts`

**修改**：
- `src/components/MainPanel/PlaylistPanel.tsx`（dnd-kit + memo + 多列表 header）
- `src/stores/playlist.ts`（多列表 store + selector）
- `src-tauri/src/commands/playlist.rs` + `crates/tt-playlist/src/lib.rs`（5 个多列表命令）
- `src/App.tsx`（挂载 useAppKeyboard）
- 5 个 Modal 组件（aria + focus trap）
- ~8 个组件补 aria-label
- `crates/tt-core/src/skin.rs`（新增 `--lyrics-inactive`）

---

## Verification

1. **编译**：`npx tsc --noEmit` + `npx biome check src` + `cargo check -p tt-core -p tt-playlist -p ttplayer`
2. **去重**：grep 确认 `getTextWidth`/`loadGeometry`/`menuItemStyle`/`resolveColor` 无重复定义
3. **多列表**：启动应用 → 新建列表 → 拖入文件 → 切换 tab → 删除列表 → 重启确认持久化
4. **拖拽**：鼠标拖动排序 + 键盘（Tab 聚焦行 → Space 拾起 → ↑↓ 移动 → Enter 落下）
5. **键盘**：Space 播放/暂停、←/→ seek、↑/↓ 音量；在 input 内按 Space 不触发播放
6. **WCAG**：Tab 键在 Modal 内循环不逃逸、Escape 关闭、关闭后焦点回到触发按钮；axe DevTools 扫描无 critical
7. **性能**：500+ 首列表切歌时观察 PlaylistPanel 是否仅当前行重渲染（React DevTools Profiler）

## Assumptions & Decisions

1. **dnd-kit React 19**：装时若 peerDep 冲突用 `--legacy-peer-deps`，验证无运行时错误
2. **不引入虚拟化**：仅 memo 优化，超大列表性能留 P2
3. **不新增 `playlist_move_range`**：dnd-kit 单条拖拽复用现有 `playlist_move_item`
4. **Modal 不重构 JSX**：仅注入 hook + aria 属性，降低布局破坏风险
5. **`saveGeometry` 是死代码**：全仓库无调用，删除即修复（非激活 bug）
6. **Escape 不集中处理**：各 Modal 自管，避免栈式协调复杂度
7. **阶段独立可交付**：每阶段完成后即可编译运行，非全做完才能用
