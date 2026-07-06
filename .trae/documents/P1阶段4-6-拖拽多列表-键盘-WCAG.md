# P1 阶段 4-6 实施计划：多列表 + dnd-kit 拖拽 / 键盘快捷键 / WCAG 修复

> 本计划承接已完成的阶段 1-3（代码去重、ipc 拆分、PlaylistRow memo），聚焦剩余三项 P1 改进。
> 用户已确认三项架构决策：① dnd-kit 作为拖拽库 ② 多列表完整 CRUD ③ ipc 按域拆分（已完成）。

---

## 0. 当前状态确认（来自代码探索）

| 模块 | 状态 | 关键证据 |
|---|---|---|
| `PlaylistManager`（Rust） | 半成品 | `playlists: Vec<Playlist>` + `active_index` 字段已存在，但缺 `list_meta/create/switch/delete/rename` 方法 |
| `commands/playlist.rs` | 半成品 | 11 个单列表命令，0 个多列表命令 |
| `lib.rs invoke_handler` | 半成品 | 11 个 playlist 命令已注册，0 个多列表命令 |
| `utils/ipc/playlist.ts` | 半成品 | 11 个 wrapper，0 个多列表 wrapper |
| `stores/playlist.ts` | 半成品 | 仅 `items/currentIndex/playMode`，无 `playlists/activeIndex` 字段 |
| `PlaylistPanel.tsx` | 半成品 | 使用 `useShallow` selector + `PlaylistRow`，但无 dnd-kit |
| `PlaylistRow.tsx` | 半成品 | memo 已就绪，但无 `useSortable` hook |
| `useHotkeys.ts` | 半成品 | 仅监听 Tauri 事件（tray/global-hotkey），无 `window.addEventListener('keydown')` |
| `:focus-visible` 规则 | 未开始 | 全 `src/` 零匹配；`MainPanel.module.css` 不存在 |
| dnd-kit 依赖 | 未开始 | package.json 无 `@dnd-kit/*` |
| `PlaylistTabs` 组件 | 未开始 | 全 `src/` 零匹配 |
| aria-label 覆盖 | 薄弱 | 仅 7 处（PlaylistRow 4 + CustomTitleBar 3） |
| Dialog 模式 | 有先例 | `FilePropertiesDialog.tsx` 使用 `.overlay` + `.dialog` + `onClick={onClose}` + `stopPropagation` 模式 |

---

## 1. 阶段 4：多列表 CRUD + dnd-kit 拖拽

### 4a. Rust 后端 — `PlaylistManager` 方法 + Tauri 命令

**文件 1：`crates/tt-playlist/src/lib.rs`**
在 `PlaylistManager` impl 块（约 line 247）`active_mut()` 之后新增：

```rust
/// 轻量元数据，用于前端 tab 列表渲染（避免传输全部 items）
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistMeta {
    pub index: usize,
    pub name: String,
    pub item_count: usize,
    pub current_index: usize,
    pub play_mode: PlayMode,  // PlayMode 已 derive Serialize
}

impl PlaylistManager {
    /// 返回所有列表的元数据 + 当前活跃 index
    pub fn list_meta(&self) -> (Vec<PlaylistMeta>, usize) {
        let metas = self.playlists.iter().enumerate().map(|(i, pl)| PlaylistMeta {
            index: i,
            name: pl.name.clone(),
            item_count: pl.items.len(),
            current_index: pl.current_index,
            play_mode: pl.play_mode,
        }).collect();
        (metas, self.active_index)
    }

    /// 创建新列表，返回新列表的 index（自动设为 active）
    pub fn create(&mut self, name: &str) -> usize {
        self.playlists.push(Playlist::new(name));
        self.active_index = self.playlists.len() - 1;
        self.active_index
    }

    /// 切换 active 列表。返回新 active 的元数据供前端刷新
    pub fn switch(&mut self, index: usize) -> Result<(), String> {
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.active_index = index;
        Ok(())
    }

    /// 删除列表（至少保留 1 个）。删除当前 active 时回退到前一个或第 0 个
    pub fn delete(&mut self, index: usize) -> Result<usize, String> {
        if self.playlists.len() <= 1 {
            return Err("Cannot delete the last playlist".to_string());
        }
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.playlists.remove(index);
        // 修正 active_index
        if self.active_index == index {
            self.active_index = if index > 0 { index - 1 } else { 0 };
        } else if self.active_index > index {
            self.active_index -= 1;
        }
        Ok(self.active_index)
    }

    /// 重命名指定列表
    pub fn rename(&mut self, index: usize, name: &str) -> Result<(), String> {
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.playlists[index].name = name.to_string();
        Ok(())
    }
}
```

**文件 2：`src-tauri/src/commands/playlist.rs`**
末尾新增 5 个命令（沿用现有 `#[tauri::command] pub async fn` + `state.playlist.lock()` + `state.playlist_saver.mark_dirty()` 模式）：

```rust
#[tauri::command]
pub async fn playlist_list_meta(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let playlist = state.playlist.lock();
    let (metas, active) = playlist.list_meta();
    serde_json::to_value((metas, active)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn playlist_create(state: State<'_, AppState>, name: String) -> Result<usize, String> {
    let mut playlist = state.playlist.lock();
    let idx = playlist.create(&name);
    state.playlist_saver.mark_dirty();
    Ok(idx)
}

#[tauri::command]
pub async fn playlist_switch(state: State<'_, AppState>, index: usize) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.switch(index)?;
    state.playlist_saver.mark_dirty();
    Ok(())
}

#[tauri::command]
pub async fn playlist_delete(state: State<'_, AppState>, index: usize) -> Result<usize, String> {
    let mut playlist = state.playlist.lock();
    let new_active = playlist.delete(index)?;
    state.playlist_saver.mark_dirty();
    Ok(new_active)
}

#[tauri::command]
pub async fn playlist_rename(state: State<'_, AppState>, index: usize, name: String) -> Result<(), String> {
    let mut playlist = state.playlist.lock();
    playlist.rename(index, &name)?;
    state.playlist_saver.mark_dirty();
    Ok(())
}
```

**文件 3：`src-tauri/src/lib.rs`**
在 `generate_handler!` 宏的现有 playlist 命令组（line 174-184）末尾追加 5 个注册：
```rust
commands::playlist::playlist_list_meta,
commands::playlist::playlist_create,
commands::playlist::playlist_switch,
commands::playlist::playlist_delete,
commands::playlist::playlist_rename,
```

### 4b. 前端 IPC wrapper

**文件 4：`src/utils/ipc/playlist.ts`**
新增 5 个 wrapper（沿用现有 `invoke('playlist_xxx', { ... })` 模式）：

```typescript
export interface PlaylistMeta {
  index: number;
  name: string;
  item_count: number;
  current_index: number;
  play_mode: PlayMode;
}

export async function playlistListMeta(): Promise<{ metas: PlaylistMeta[]; activeIndex: number }> {
  const [metas, activeIndex] = await invoke<[PlaylistMeta[], number]>('playlist_list_meta');
  return { metas, activeIndex };
}
export async function playlistCreate(name: string): Promise<number> {
  return invoke<number>('playlist_create', { name });
}
export async function playlistSwitch(index: number): Promise<void> {
  return invoke('playlist_switch', { index });
}
export async function playlistDelete(index: number): Promise<number> {
  return invoke<number>('playlist_delete', { index });
}
export async function playlistRename(index: number, name: string): Promise<void> {
  return invoke('playlist_rename', { index, name });
}
```

### 4c. 前端 store 扩展

**文件 5：`src/stores/playlist.ts`**
扩展 store（保留现有 `items/currentIndex/playMode` 字段不变，新增多列表元数据字段）：

```typescript
interface PlaylistStoreState {
  // 现有字段（保持不变）
  items: PlaylistItem[];
  currentIndex: number;
  playMode: PlayMode;
  setItems, setCurrentIndex, setPlayMode, removeItem, moveItem;  // 现有 actions

  // 新增多列表字段
  metas: PlaylistMeta[];        // 所有列表元数据
  activeIndex: number;          // 当前活跃列表 index
  loadMetas: () => Promise<void>;
  createPlaylist: (name: string) => Promise<void>;
  switchPlaylist: (index: number) => Promise<void>;   // 切换后需刷新 items/currentIndex/playMode
  deletePlaylist: (index: number) => Promise<void>;
  renamePlaylist: (index: number, name: string) => Promise<void>;
}
```

**关键实现细节**：
- `loadMetas`：调用 `playlistListMeta()`，写入 `metas` + `activeIndex`，同时调用现有 `getPlaylist()` 刷新 `items/currentIndex`
- `switchPlaylist`：先 `playlistSwitch(index)`，再 `loadMetas()` + `getPlaylist()` 刷新本地状态
- `createPlaylist`：`playlistCreate(name)` → `loadMetas()` → `getPlaylist()`（新列表为空，items=[]）
- `deletePlaylist`：`playlistDelete(index)` → `loadMetas()` → `getPlaylist()`（活跃 index 已在后端修正）
- `renamePlaylist`：`playlistRename(index, name)` → `loadMetas()`（仅元数据变化，items 不变）

### 4d. dnd-kit 安装 + PlaylistRow 集成

**文件 6：`package.json`**
安装依赖：
```bash
npm install @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities
```
预期版本：`@dnd-kit/core ^6.x`、`@dnd-kit/sortable ^8.x`、`@dnd-kit/utilities ^3.x`

**文件 7：`src/components/MainPanel/PlaylistRow.tsx`**
改造为 sortable item：
- 新增 import：`{ useSortable } from '@dnd-kit/sortable'`、`{ CSS } from '@dnd-kit/utilities'`
- 在 `PlaylistRowBase` 内调用 `const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.path });`
- 根容器 `<div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }} {...attributes} {...listeners}>`
- **保留**现有 ↑/↓ 按钮（作为键盘可达性的辅助）—— 在按钮上添加 `{...listeners}` 会让拖拽与按钮冲突；解决方案是仅在行主体（非按钮区域）应用 `{...listeners}`，按钮保持原有 onClick
- memo 比较函数需新增 `isDragging` 字段比较（避免拖拽中重渲染丢失 transform）

**文件 8：`src/components/MainPanel/PlaylistPanel.tsx`**
集成 DndContext + SortableContext：
- 新增 import：`{ DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core'`、`{ SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'`、`{ arrayMove } from '@dnd-kit/sortable'`
- 创建 sensors：`useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))`
- 包裹列表：`<DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}><SortableContext items={items.map(i => i.path)} strategy={verticalListSortingStrategy}>{items.map(...)}</SortableContext></DndContext>`
- `handleDragEnd` 实现：计算新旧 index → 调用 `moveItem(oldIndex, newIndex)`（复用现有 store action，内部已调用 `playlistMoveItem` IPC）

### 4e. PlaylistTabs 组件 + Create/Rename Dialog

**文件 9（新建）：`src/components/MainPanel/PlaylistTabs.tsx`**
- 渲染水平 tab 条：每个 tab 显示 `name (item_count)`，活跃 tab 高亮
- 末尾「+」按钮 → 打开 Create Playlist dialog
- 每个 tab 右键或悬浮「⋯」按钮 → 弹出小菜单（重命名 / 删除）
- **WCAG**：`role="tablist"` 容器 + `role="tab"` 子项 + `aria-selected` + `aria-controls` + 键盘 ←/→ 切换
- 调用 store 的 `switchPlaylist/createPlaylist/deletePlaylist/renamePlaylist`

**文件 10（新建）：`src/components/MainPanel\PlaylistTabs.module.css`**
- tab 条样式（与现有 PlaylistPanel.module.css 视觉风格一致）

**文件 11（新建）：`src/components/MainPanel\CreatePlaylistDialog.tsx`**
- 沿用 `FilePropertiesDialog.tsx` 的 overlay + dialog 模式
- 单输入框（playlist name）+ 确定/取消按钮
- 支持 `mode: 'create' | 'rename'` 和 `initialName`
- **WCAG**：`role="dialog" aria-modal="true" aria-labelledby`；自动 focus 第一个输入框；Esc 关闭；Tab 焦点陷阱

**文件 12：`src/components/MainPanel/PlaylistPanel.tsx`**
在列表顶部插入 `<PlaylistTabs />`，下方保留现有列表区域。

---

## 2. 阶段 5：键盘快捷键（Space / ← / → / Delete）

**文件：`src/hooks/useHotkeys.ts`**
在现有 Tauri 事件监听之外，新增 `window.addEventListener('keydown', handler)`：

```typescript
useEffect(() => {
  const handler = (e: KeyboardEvent) => {
    // 1. 输入控件中不拦截
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
        target.isContentEditable || target.getAttribute('role') === 'combobox') {
      return;
    }
    // 2. 有打开的 dialog/portal 时不拦截（避免冲突）
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        handlePlayPause();
        break;
      case 'ArrowRight':
        e.preventDefault();
        handleNext();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        handlePrev();
        break;
      case 'Delete':
      case 'Backspace':  // macOS Delete
        e.preventDefault();
        handleRemoveCurrent();
        break;
    }
  };
  window.addEventListener('keydown', handler);
  return () => window.removeEventListener('keydown', handler);
}, [handlePlayPause, handleNext, handlePrev, handleRemoveCurrent]);
```

**`handleRemoveCurrent`** 需新增：从 `usePlaylistStore` 取 `currentIndex`，调用 `removeItem(currentIndex)`，再调用 `playIndex(currentIndex)`（播放删除后的同位置曲目）。

**过滤规则**（避免误触发）：
- INPUT/TEXTAREA/contenteditable/combobox 内不拦截
- 打开 dialog/overlay 时不拦截（CreatePlaylistDialog、FilePropertiesDialog 等）
- 全屏播放器已有自己的 Escape 处理，不冲突

**依赖稳定性**：`handlePlayPause/handleNext/handlePrev` 来自 `useHotkeys` 自身返回值（已用 useCallback）；`handleRemoveCurrent` 用 `useRef` 持有最新 currentIndex 后用空依赖 useCallback 包裹（沿用阶段 3 模式）。

---

## 3. 阶段 6：WCAG 修复

### 6a. `:focus-visible` 全局规则（最高优先级）

**文件 1（新建）：`src/styles/focus-visible.css`**
```css
/* 键盘焦点时显示可见轮廓；鼠标点击不显示，避免视觉噪音 */
:focus-visible {
  outline: 2px solid var(--accent-color, #6c78f0);
  outline-offset: 2px;
  border-radius: 4px;
}
button:focus-visible,
[role="tab"]:focus-visible,
[role="menuitem"]:focus-visible,
input:focus-visible,
select:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--accent-color, #6c78f0);
  outline-offset: 2px;
}
/* 隐藏鼠标点击的 focus ring */
:focus:not(:focus-visible) {
  outline: none;
}
```

**文件 2：`src/main.tsx`**（或入口 CSS）
import 上述 css（确保在所有组件 CSS 之前加载，以便组件可覆盖）。
需先确认 `--accent-color` CSS 变量是否已存在；如不存在，复用 `--text-primary` 或 skin 系统的强调色。

### 6b. aria-label 补全

**文件：`src/components/MainPanel/MainPanel.tsx`**
- 添加文件按钮（`addBtnRef`）：`aria-label="添加文件"`
- 最大化/最小化/关闭按钮：已有（CustomTitleBar）
- 进度条容器：`role="slider" aria-label="播放进度" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}`
- 音量条：`role="slider" aria-label="音量" aria-valuenow={volume} ...`

**文件：`src/components/MainPanel/PlaylistPanel.tsx`**
- 播放模式下拉：`aria-label="播放模式"`
- 全选/全不选按钮：`aria-label="全选"/"全不选"`
- 批量编辑按钮：`aria-label="批量编辑标签"`

**文件：`src/components/MainPanel/PlaylistRow.tsx`**
- 已有 4 个 aria-label（上移/下移/移除/选择）—— 保持
- 行容器：`role="row"` 或保持 div（拖拽场景下 role 处理见 dnd-kit 文档）
- 双击播放区域：`aria-label="播放此曲目"`

**文件：`src/components/MainPanel/PlaylistTabs.tsx`（新建）**
- 见阶段 4e，已包含 tablist/tab 角色

### 6c. 模态焦点陷阱

**文件：`src/components/MainPanel/CreatePlaylistDialog.tsx`（新建）**
```typescript
useEffect(() => {
  const dialog = dialogRef.current;
  if (!dialog) return;
  const focusable = dialog.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  first.focus();
  const trap = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  dialog.addEventListener('keydown', trap);
  return () => dialog.removeEventListener('keydown', trap);
}, [open]);
```
Esc 关闭：`onKeyDown={(e) => e.key === 'Escape' && onClose()}`

**文件：`src/components/FilePropertiesDialog.tsx`**
补充同样的焦点陷阱逻辑（如已存在则跳过）。

### 6d. 对比度验证

**已完成（上一轮）**：FullscreenPlayer.css 已用 `--text-secondary`/`--text-primary` 替换硬编码白色，对比度达标。

**待验证项**：
- `PlaylistPanel.module.css` 中 `.modeSelect` 在浅色主题下的对比度
- `PlaylistTabs.module.css`（新建）中 tab 文字对比度
- `CreatePlaylistDialog` 中 overlay 与 dialog 文字对比度

**标准**：WCAG AA（4.5:1 文本，3:1 大文本/UI 组件）。所有新建 CSS 优先使用 `--text-primary`/`--text-secondary` 等主题变量，避免硬编码颜色。

---

## 4. 验证步骤

### 编译验证
1. `cargo check -p tt-playlist`（验证 Rust 方法）
2. `cargo check -p tt-core`（验证 commands 编译）
3. `npx tsc --noEmit`（验证 TS 类型）
4. `npx biome check src`（验证代码风格）

### 运行时验证（需用户手动测试）
1. **多列表 CRUD**：启动应用 → 看到 Default tab → 点「+」创建新列表 → 切换 tab → 重命名 → 删除（验证剩 1 个时拒绝删除）
2. **拖拽排序**：在播放列表中拖动某行到新位置 → 验证顺序变化 + 当前播放曲目不变 + 重启后顺序保留
3. **键盘快捷键**：Space 暂停/播放、→ 下一首、← 上一首、Delete 删除当前曲目（验证在输入框中按 Space 不被拦截）
4. **WCAG**：
   - 用 Tab 键遍历所有按钮，验证 `:focus-visible` 轮廓可见
   - 打开 Create Playlist dialog，验证焦点自动落在输入框 + Tab 循环 + Esc 关闭
   - 用屏幕阅读器（NVDA/VoiceOver）验证 tab/按钮朗读正确

### 回归验证
- 阶段 1-3 的改动（utils/ipc/memo）不应被破坏
- 现有 ↑/↓ 按钮仍可正常工作（dnd-kit 与按钮共存）
- 现有 Tauri 全局快捷键（Ctrl+Alt+P 等）仍生效

---

## 5. 实施顺序

1. **阶段 4a**：Rust 后端（3 文件） → `cargo check -p tt-playlist -p tt-core`
2. **阶段 4b-c**：前端 IPC + store（2 文件）
3. **阶段 4d**：安装 dnd-kit + PlaylistRow + PlaylistPanel 集成（3 文件）→ `npx tsc --noEmit`
4. **阶段 4e**：PlaylistTabs + CreatePlaylistDialog（3 新建文件 + PlaylistPanel 注入）
5. **阶段 5**：useHotkeys keydown 监听（1 文件）
6. **阶段 6a**：focus-visible CSS（1 新建 + main.tsx import）
7. **阶段 6b-c**：aria-label + 焦点陷阱（多文件局部修改）
8. **阶段 6d**：对比度验证（按需调整 CSS 变量）
9. **最终编译验证**：`cargo check` + `npx tsc --noEmit` + `npx biome check src`

---

## 6. 假设与决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 拖拽库 | dnd-kit | 用户已确认；自带键盘 a11y（KeyboardSensor + sortableKeyboardCoordinates） |
| 多列表 UI 范围 | 完整 CRUD（创建/切换/删除/重命名） | 用户已确认 |
| Tab UI 位置 | PlaylistPanel 顶部 | 与播放列表强相关，不污染 MainPanel |
| Dialog 模式 | overlay + 焦点陷阱 | 复用 FilePropertiesDialog 先例；满足 WCAG 模态要求 |
| 键盘删除键 | Delete + Backspace | macOS Delete 是 Backspace，兼容双键 |
| ↑/↓ 按钮是否保留 | 保留 | 键盘可达性 + 与 dnd-kit 不冲突（按钮 onClick 不挂 listeners） |
| `--accent-color` CSS 变量 | 优先复用现有；不存在则用 `--text-primary` | 避免引入新主题变量；先用现有再优化 |
| 删除最后一首曲目后行为 | 不自动播放（items 为空） | 避免越界；UI 显示空列表 |
| 多列表持久化 | 复用现有 `playlists.json` | `PlaylistManager.save()` 已序列化全部 playlists，无需新增持久化逻辑 |

## 7. 风险与缓解

1. **dnd-kit 与现有 ↑/↓ 按钮 onClick 冲突**：仅在行主体应用 `{...listeners}`，按钮区域不挂载 listeners。
2. **switchPlaylist 后 currentFile 与新列表不同步**：store action 内联 `getPlaylist()` + `playIndex(0)` 或保持停止状态（待用户操作）—— 默认保持停止状态，避免自动播放意外曲目。
3. **focus-visible 全局规则可能影响现有 `:focus` 样式**：用 `:focus:not(:focus-visible) { outline: none }` 仅隐藏鼠标 focus，保留键盘 focus。
4. **Delete 键误删**：阶段 5 已过滤输入控件 + dialog 打开时不拦截。
5. **PlaylistRow memo 在 dnd-kit transform 中失效**：memo 比较需排除 `isDragging` 或单独处理（实测后调整）。

---

## 8. 文件变更总览

### 新建文件（7 个）
- `src/components/MainPanel/PlaylistTabs.tsx`
- `src/components/MainPanel/PlaylistTabs.module.css`
- `src/components/MainPanel/CreatePlaylistDialog.tsx`
- `src/components/MainPanel/CreatePlaylistDialog.module.css`
- `src/styles/focus-visible.css`
- （PlaylistRow.tsx 是阶段 3 已建，本阶段改造）

### 修改文件（11 个）
- `crates/tt-playlist/src/lib.rs`（+ PlaylistMeta + 5 方法）
- `src-tauri/src/commands/playlist.rs`（+ 5 命令）
- `src-tauri/src/lib.rs`（+ 5 命令注册）
- `src/utils/ipc/playlist.ts`（+ 5 wrapper + PlaylistMeta 类型）
- `src/stores/playlist.ts`（+ metas/activeIndex 字段 + 5 actions）
- `src/components/MainPanel/PlaylistPanel.tsx`（+ DndContext + PlaylistTabs 注入）
- `src/components/MainPanel/PlaylistRow.tsx`（+ useSortable）
- `src/hooks/useHotkeys.ts`（+ window keydown 监听）
- `src/components/MainPanel/MainPanel.tsx`（+ aria-label 补全）
- `src/components/FilePropertiesDialog.tsx`（+ 焦点陷阱，如缺）
- `src/main.tsx`（+ import focus-visible.css）
- `package.json`（+ @dnd-kit/* 依赖）

### 删除文件
无
