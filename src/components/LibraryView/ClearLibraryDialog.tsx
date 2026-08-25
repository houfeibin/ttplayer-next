import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icon';
import { useLibraryStore } from '@/stores/library';
import styles from './ClearLibraryDialog.module.css';

interface Props {
  onClose: () => void;
}

export default function ClearLibraryDialog({ onClose }: Props) {
  const library = useLibraryStore((s) => s.library);
  const clearLibrary = useLibraryStore((s) => s.clearLibrary);
  const scanning = useLibraryStore((s) => s.scanning);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Auto-focus + Esc close + Tab focus trap (mirrors ScanDialog pattern).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    first.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!clearing) onClose();
        return;
      }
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
  }, [onClose, clearing]);

  const tracks = library?.tracks.length ?? 0;
  const albums = library?.albums.length ?? 0;
  const artists = library?.artists.length ?? 0;
  const genres = library?.genres.length ?? 0;

  const handleConfirm = async () => {
    setClearing(true);
    setError(null);
    try {
      await clearLibrary();
      onClose();
    } catch (e) {
      setError(String(e));
      setClearing(false);
    }
  };

  const busy = clearing || scanning;

  return (
    <div className={styles.overlay} onClick={busy ? undefined : onClose}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="clear-library-dialog-title"
      >
        <div id="clear-library-dialog-title" className={styles.title}>
          <span style={{ marginRight: 6 }}>
            <Icon name="trash" size={15} />
          </span>
          清空媒体库
        </div>

        <div className={styles.warning}>
          此操作将清空媒体库中的所有索引数据，包括：
          <ul className={styles.impactList}>
            <li>
              <strong>{tracks}</strong> 首曲目
            </li>
            <li>
              <strong>{albums}</strong> 张专辑
            </li>
            <li>
              <strong>{artists}</strong> 位艺术家
            </li>
            <li>
              <strong>{genres}</strong> 个流派
            </li>
          </ul>
        </div>

        <div className={styles.notice}>
          <span style={{ marginRight: 6 }}>
            <Icon name="warning" size={14} />
          </span>
          磁盘上的实际音频文件不会被删除，仅清除媒体库索引。 重新扫描原文件夹可完整恢复库数据。
        </div>

        {error && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.btn} ${styles.secondary}`}
            onClick={onClose}
            disabled={busy}
          >
            取消
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.danger}`}
            onClick={handleConfirm}
            disabled={busy || (tracks === 0 && albums === 0 && artists === 0 && genres === 0)}
          >
            {clearing ? '清空中...' : '确认清空'}
          </button>
        </div>
      </div>
    </div>
  );
}
