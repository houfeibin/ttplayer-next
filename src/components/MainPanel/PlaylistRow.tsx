import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { memo } from 'react';
import { Icon } from '@/components/icon';
import { type PlaylistItem, pathToName } from '@/stores/playlist';
import styles from './PlaylistPanel.module.css';

interface Props {
  item: PlaylistItem;
  index: number;
  isCurrent: boolean;
  isLast: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
}

function PlaylistRowBase({
  item,
  index,
  isCurrent,
  isLast,
  onPlay,
  onRemove,
  onMoveUp,
  onMoveDown,
}: Props) {
  const name = pathToName(item.path);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.path,
  });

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
      onClick={() => onPlay(index)}
      title={item.path}
      {...attributes}
    >
      {/* Drag handle: the row content area. Listeners live here so the
          action buttons (↑/↓/✕) keep working without triggering a drag. */}
      <div className={styles.rowInfo} {...listeners}>
        <span className={styles.index}>{index + 1}</span>
        <span className={styles.dotIndicator}></span>
        <span className={styles.name}>{name}</span>
        <span className={styles.formatTag}>{item.format}</span>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.iconBtn}
          onClick={(e) => {
            e.stopPropagation();
            onMoveUp(index);
          }}
          disabled={index === 0}
          title="上移"
          aria-label="上移"
        >
          <Icon name="up" size={13} />
        </button>
        <button
          className={styles.iconBtn}
          onClick={(e) => {
            e.stopPropagation();
            onMoveDown(index);
          }}
          disabled={isLast}
          title="下移"
          aria-label="下移"
        >
          <Icon name="down" size={13} />
        </button>
        <button
          className={styles.removeBtn}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(index);
          }}
          title="移除"
          aria-label="移除"
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  );
}

const PlaylistRow = memo(
  PlaylistRowBase,
  (a, b) =>
    a.item.path === b.item.path &&
    a.index === b.index &&
    a.isCurrent === b.isCurrent &&
    a.isLast === b.isLast,
);

export default PlaylistRow;
