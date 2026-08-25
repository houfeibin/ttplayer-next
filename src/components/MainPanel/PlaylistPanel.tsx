import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useCallback, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '@/stores/player';
import { usePlaylistStore } from '@/stores/playlist';
import { Icon } from '@/components/icon';
import { playIndex, playlistMoveItem, removeTrack } from '@/utils/ipc';
import { logWarn } from '@/utils/logger';
import styles from './PlaylistPanel.module.css';
import PlaylistRow from './PlaylistRow';
import PlaylistTabs from './PlaylistTabs';

export default function PlaylistPanel() {
  const { items, currentIndex, removeItem, moveItem } = usePlaylistStore(
    useShallow((s) => ({
      items: s.items,
      currentIndex: s.currentIndex,
      removeItem: s.removeItem,
      moveItem: s.moveItem,
    })),
  );
  const state = usePlayerStore((s) => s.state);
  const listRef = useRef<HTMLDivElement>(null);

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

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = items.findIndex((i) => i.path === active.id);
      const newIndex = items.findIndex((i) => i.path === over.id);
      if (oldIndex < 0 || newIndex < 0) return;
      moveItem(oldIndex, newIndex);
      playlistMoveItem(oldIndex, newIndex).catch((e) => logWarn('playlistMoveItem', e));
    },
    [items, moveItem],
  );

  // Scroll to the current track whenever currentIndex changes.
  // 切歌/切歌列表时瞬时定位，无滚动动画。CSS scroll-behavior:smooth 会让
  // behavior:'auto' 仍平滑，因此显式用 'instant' 强制无动画；
  // block:'nearest' 仅当当前项在视口外才滚动。
  useEffect(() => {
    if (currentIndex < 0 || !listRef.current) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-index="${currentIndex}"]`);
    row?.scrollIntoView({ behavior: 'instant', block: 'nearest' });
  }, [currentIndex]);

  const handlePlay = useCallback(async (index: number) => {
    if (
      index === currentIndexRef.current &&
      (stateRef.current === 'Playing' || stateRef.current === 'Paused')
    )
      return;
    try {
      await playIndex(index);
    } catch (e) {
      logWarn('playIndex', e);
    }
  }, []);

  const handleRemove = useCallback(
    async (index: number) => {
      removeItem(index);
      await removeTrack(index);
    },
    [removeItem],
  );

  const handleMoveUp = useCallback(
    async (index: number) => {
      if (index === 0) return;
      moveItem(index, index - 1);
      await playlistMoveItem(index, index - 1);
    },
    [moveItem],
  );

  const handleMoveDown = useCallback(
    async (index: number) => {
      if (index >= itemsLengthRef.current - 1) return;
      moveItem(index, index + 1);
      await playlistMoveItem(index, index + 1);
    },
    [moveItem],
  );

  return (
    <div className={styles.section}>
      <PlaylistTabs />
      <div className={styles.header}>
        <span className={styles.headerTitle}>播放列表</span>
        <div className={styles.headerRight}>
          <span className={styles.count}>{items.length} 首</span>
        </div>
      </div>

      {items.length === 0 ? (
        <div className={styles.empty}>
          <span><Icon name="playlist" size={15} /> 播放列表为空</span>
          <span className={styles.emptyHint}>拖入音频文件或点击 <Icon name="folder" size={13} /> 打开</span>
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
                  isLast={i === items.length - 1}
                  onPlay={handlePlay}
                  onRemove={handleRemove}
                  onMoveUp={handleMoveUp}
                  onMoveDown={handleMoveDown}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
}
