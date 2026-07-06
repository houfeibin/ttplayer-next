import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { listen, emitTo } from '@tauri-apps/api/event';
import { useShallow } from 'zustand/react/shallow';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { usePlayerStore } from '@/stores/player';
import { usePlaylistStore, type PlayMode } from '@/stores/playlist';
import {
  playIndex, removeTrack, playlistMoveItem, playlistGetPlayMode, playlistSetPlayMode,
} from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import { computeMenuPosition } from '@/utils/menuPosition';
import { menuItemStyle, menuItemHoverStyle, menuItemActiveStyle } from '@/utils/menuStyles';
import PlaylistRow from './PlaylistRow';
import PlaylistTabs from './PlaylistTabs';
import styles from './PlaylistPanel.module.css';

const PLAY_MODES: { value: PlayMode; label: string; icon: string }[] = [
  { value: 'sequential', label: '顺序播放', icon: '→' },
  { value: 'loop', label: '列表循环', icon: '↻' },
  { value: 'loop_one', label: '单曲循环', icon: '⟲' },
  { value: 'random', label: '随机播放', icon: '🔀' },
  { value: 'single', label: '播完停止', icon: '■' },
];

/** Debounce (ms) for scrolling to the current track. Prevents UI flicker
 *  during rapid successive track changes (e.g. auto-skip through corrupt files). */
const SCROLL_DEBOUNCE_MS = 500;

export default function PlaylistPanel() {
  const { items, currentIndex, playMode, removeItem, moveItem, setPlayMode } =
    usePlaylistStore(useShallow((s) => ({
      items: s.items,
      currentIndex: s.currentIndex,
      playMode: s.playMode,
      removeItem: s.removeItem,
      moveItem: s.moveItem,
      setPlayMode: s.setPlayMode,
    })));
  const state = usePlayerStore((s) => s.state);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollTimerRef = useRef<number | null>(null);

  // Refs for stable callbacks (avoid re-creating handlers on every state change,
  // which would defeat React.memo on PlaylistRow).
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const stateRef = useRef(state);
  stateRef.current = state;
  const itemsLengthRef = useRef(items.length);
  itemsLengthRef.current = items.length;

  // dnd-kit sensors: PointerSensor with a 5px activation distance (so a
  // simple click to play doesn't start a drag), plus KeyboardSensor for
  // a11y (Space to pick up, arrows to move, Space to drop).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.path === active.id);
    const newIndex = items.findIndex((i) => i.path === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    moveItem(oldIndex, newIndex);
    playlistMoveItem(oldIndex, newIndex).catch((e) => logWarn('playlistMoveItem', e));
  }, [items, moveItem]);

  // ─── 播放模式下拉菜单 ───
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeBtnRef = useRef<HTMLButtonElement>(null);
  const [modeMenuPos, setModeMenuPos] = useState<{ top: number; left: number } | null>(null);

  // ─── 多选与批量编辑 ───
  const [selectMode, setSelectMode] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const toggleCheck = useCallback((path: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const checkAll = useCallback(() => {
    setChecked(new Set(items.map((i) => i.path)));
  }, [items]);

  const checkNone = useCallback(() => setChecked(new Set()), []);

  /** 打开批量编辑独立窗口。创建 WebviewWindow 后，等待新窗口发出
   *  `batch-editor-ready` 事件，再通过 `emitTo` 发送选中的文件路径。 */
  const openBatchEditor = useCallback(async () => {
    const selectedPaths = Array.from(checked);
    if (selectedPaths.length === 0) return;

    // 若窗口已存在则聚焦，否则创建新窗口
    let existing: WebviewWindow | null = null;
    try {
      existing = await WebviewWindow.getByLabel('batch-editor');
    } catch {
      // 忽略：窗口不存在
    }
    if (existing) {
      await existing.setFocus();
      return;
    }

    // 创建独立窗口（无系统标题栏，使用自定义标题栏）
    const win = new WebviewWindow('batch-editor', {
      url: 'batch-editor.html',
      title: '批量标签编辑',
      width: 650,
      height: 480,
      minWidth: 640,
      minHeight: 480,
      resizable: true,
      center: true,
      decorations: false,
    });

    // 等待新窗口就绪后发送 paths
    const unlistenP = listen('batch-editor-ready', async () => {
      try {
        await emitTo('batch-editor', 'batch-edit-paths', selectedPaths);
      } catch (e) {
        logWarn('emit batch-edit-paths', e);
      }
    });

    // 窗口关闭时清理
    win.once('tauri:destroyed', () => {
      unlistenP.then((fn) => fn());
    });
  }, [checked]);

  // 当菜单打开时，计算按钮在视口中的位置，供 fixed 定位的菜单使用。
  // 使用共享的 computeMenuPosition 工具：自动处理垂直翻转（空间不足时向上）
  // 与水平裁剪（右侧空间不足时左移），确保菜单在任何屏幕尺寸下都完整可见。
  const MENU_MIN_WIDTH = 160;
  const MENU_ITEM_HEIGHT = 36;
  const MENU_PADDING = 8;
  useEffect(() => {
    if (!modeMenuOpen || !modeBtnRef.current) {
      setModeMenuPos(null);
      return;
    }
    const rect = modeBtnRef.current.getBoundingClientRect();
    const menuHeight = PLAY_MODES.length * MENU_ITEM_HEIGHT + MENU_PADDING;
    setModeMenuPos(computeMenuPosition(rect, MENU_MIN_WIDTH, menuHeight));
  }, [modeMenuOpen]);

  // 菜单打开时监听窗口尺寸变化，重新计算位置以避免遮挡。
  useEffect(() => {
    if (!modeMenuOpen || !modeBtnRef.current) return;
    const recompute = () => {
      if (!modeBtnRef.current) return;
      const rect = modeBtnRef.current.getBoundingClientRect();
      const menuHeight = PLAY_MODES.length * MENU_ITEM_HEIGHT + MENU_PADDING;
      setModeMenuPos(computeMenuPosition(rect, MENU_MIN_WIDTH, menuHeight));
    };
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [modeMenuOpen]);

  // Load play mode on mount
  useEffect(() => {
    playlistGetPlayMode()
      .then((m) => setPlayMode(m as PlayMode))
      .catch(err => logWarn('播放模式读取', err));
  }, [setPlayMode]);

  // Scroll to the current track whenever currentIndex changes.
  // Debounced by SCROLL_DEBOUNCE_MS to prevent flicker during rapid track
  // changes (e.g. auto-skip through multiple corrupt files). The highlight
  // (CSS .active class) updates immediately — only the scroll is debounced.
  // Uses `behavior: 'smooth'` for a ~300ms ease-out animation.
  useEffect(() => {
    if (currentIndex < 0 || !listRef.current) return;
    // Clear any pending scroll timer (rapid change coalescing)
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      scrollTimerRef.current = null;
      const row = listRef.current?.querySelector<HTMLElement>(
        `[data-index="${currentIndex}"]`
      );
      // `block: 'nearest'` avoids unnecessary scrolling when the row is
      // already visible, and only scrolls when the current track is off-screen.
      row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, SCROLL_DEBOUNCE_MS);
    return () => {
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, [currentIndex]);

  const handlePlay = useCallback(async (index: number) => {
    if (index === currentIndexRef.current && (stateRef.current === 'Playing' || stateRef.current === 'Paused')) return;
    try {
      await playIndex(index);
    } catch (e) {
      logWarn('playIndex', e);
    }
  }, []);

  const handleRemove = useCallback(async (index: number) => {
    removeItem(index);
    await removeTrack(index);
  }, [removeItem]);

  const handleMoveUp = useCallback(async (index: number) => {
    if (index === 0) return;
    moveItem(index, index - 1);
    await playlistMoveItem(index, index - 1);
  }, [moveItem]);

  const handleMoveDown = useCallback(async (index: number) => {
    if (index >= itemsLengthRef.current - 1) return;
    moveItem(index, index + 1);
    await playlistMoveItem(index, index + 1);
  }, [moveItem]);

  const handleModeSelect = useCallback(async (mode: PlayMode) => {
    setPlayMode(mode);
    setModeMenuOpen(false);
    try {
      await playlistSetPlayMode(mode);
    } catch (e) {
      logWarn('playlistSetPlayMode', e);
    }
  }, [setPlayMode]);

  // 当前播放模式的展示信息
  const currentMode = PLAY_MODES.find((m) => m.value === playMode) ?? PLAY_MODES[0];

  return (
    <div className={styles.section}>
      <PlaylistTabs />
      <div className={styles.header}>
        <span className={styles.headerTitle}>播放列表</span>
        <div className={styles.headerRight}>
          <button
            className={`${styles.modeSelect} ${selectMode ? styles.modeSelectActive : ''}`}
            onClick={() => {
              const next = !selectMode;
              setSelectMode(next);
              if (!next) checkNone();
            }}
            title="多选模式"
            type="button"
          >{selectMode ? `☑ ${checked.size} 项` : '☑ 多选'}</button>
          {selectMode && (
            <>
              <button className={styles.modeSelect} onClick={checkAll} title="全选" type="button">全选</button>
              <button
                className={styles.modeSelect}
                onClick={openBatchEditor}
                disabled={checked.size === 0}
                title="批量编辑标签"
                type="button"
              >🏷 批量编辑</button>
            </>
          )}
          <button
            ref={modeBtnRef}
            className={`${styles.modeSelect} ${modeMenuOpen ? styles.modeSelectActive : ''}`}
            onClick={() => setModeMenuOpen((v) => !v)}
            title="播放模式"
            aria-haspopup="menu"
            aria-expanded={modeMenuOpen}
            type="button"
          >
            {currentMode.icon} {currentMode.label} ▾
          </button>
          <span className={styles.count}>{items.length} 首</span>
        </div>
      </div>
      {modeMenuOpen && modeMenuPos && createPortal(
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
            onClick={() => setModeMenuOpen(false)}
          />
          <div
            role="menu"
            style={{
              position: 'fixed',
              top: modeMenuPos.top,
              left: modeMenuPos.left,
              minWidth: 140,
              background: 'var(--bg-tertiary, rgba(30, 30, 46, 0.96))',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-color, rgba(255,255,255,0.1))',
              borderRadius: 10,
              padding: 4,
              boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
              zIndex: 9999,
            }}
          >
            {PLAY_MODES.map((m) => {
              const isActive = m.value === playMode;
              const baseStyle = isActive
                ? { ...menuItemStyle, ...menuItemActiveStyle }
                : menuItemStyle;
              return (
                <button
                  key={m.value}
                  style={baseStyle}
                  onMouseEnter={(e) => {
                    if (!isActive) Object.assign(e.currentTarget.style, menuItemHoverStyle);
                  }}
                  onMouseLeave={(e) => {
                    Object.assign(e.currentTarget.style, baseStyle);
                  }}
                  onClick={() => handleModeSelect(m.value)}
                  title={m.label}
                  type="button"
                >{m.icon} {m.label}</button>
              );
            })}
          </div>
        </>,
        document.body,
      )}

      {items.length === 0 ? (
        <div className={styles.empty}>
          <span>📋 播放列表为空</span>
          <span className={styles.emptyHint}>拖入音频文件或点击 📂 打开</span>
        </div>
      ) : (
        <div className={styles.list} ref={listRef}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={items.map((i) => i.path)}
              strategy={verticalListSortingStrategy}
            >
              {items.map((item, i) => (
                <PlaylistRow
                  key={item.path}
                  item={item}
                  index={i}
                  isCurrent={i === currentIndex}
                  isChecked={checked.has(item.path)}
                  isSelectMode={selectMode}
                  isLast={i === items.length - 1}
                  onPlay={handlePlay}
                  onRemove={handleRemove}
                  onMoveUp={handleMoveUp}
                  onMoveDown={handleMoveDown}
                  onToggleCheck={toggleCheck}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
}
