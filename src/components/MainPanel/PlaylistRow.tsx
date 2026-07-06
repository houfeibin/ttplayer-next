import { memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { pathToName, type PlaylistItem } from '@/stores/playlist';
import styles from './PlaylistPanel.module.css';

interface Props {
  item: PlaylistItem;
  index: number;
  isCurrent: boolean;
  isChecked: boolean;
  isSelectMode: boolean;
  isLast: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onToggleCheck: (path: string) => void;
}

function PlaylistRowBase({
  item, index, isCurrent, isChecked, isSelectMode, isLast,
  onPlay, onRemove, onMoveUp, onMoveDown, onToggleCheck,
}: Props) {
  const name = pathToName(item.path);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.path });

  return (
    <div
      ref={setNodeRef}
      data-index={index}
      className={`${styles.row} ${isCurrent ? styles.active : ''} ${isDragging ? styles.dragging : ''}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        zIndex: isDragging ? 100 : undefined,
      }}
      onClick={() => (isSelectMode ? onToggleCheck(item.path) : onPlay(index))}
      title={item.path}
      {...attributes}
    >
      {/* Drag handle: the row content area. Listeners live here so the
          action buttons (↑/↓/✕) keep working without triggering a drag. */}
      <div className={styles.rowInfo} {...listeners}>
        {isSelectMode ? (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleCheck(item.path)}
            onClick={(e) => e.stopPropagation()}
            style={{ accentColor: 'var(--accent)' }}
            aria-label={`选择 ${name}`}
          />
        ) : (
          <span className={styles.index}>{index + 1}</span>
        )}
        <span className={styles.dotIndicator}></span>
        <span className={styles.name}>{name}</span>
        <span className={styles.formatTag}>{item.format}</span>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.iconBtn}
          onClick={(e) => { e.stopPropagation(); onMoveUp(index); }}
          disabled={index === 0}
          title="上移"
          aria-label="上移"
        >↑</button>
        <button
          className={styles.iconBtn}
          onClick={(e) => { e.stopPropagation(); onMoveDown(index); }}
          disabled={isLast}
          title="下移"
          aria-label="下移"
        >↓</button>
        <button
          className={styles.removeBtn}
          onClick={(e) => { e.stopPropagation(); onRemove(index); }}
          title="移除"
          aria-label="移除"
        >✕</button>
      </div>
    </div>
  );
}

const PlaylistRow = memo(PlaylistRowBase, (a, b) =>
  a.item.path === b.item.path &&
  a.index === b.index &&
  a.isCurrent === b.isCurrent &&
  a.isChecked === b.isChecked &&
  a.isSelectMode === b.isSelectMode &&
  a.isLast === b.isLast
);

export default PlaylistRow;
