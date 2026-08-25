import { useEffect, useRef, useState } from 'react';
import { useLibraryStore } from '@/stores/library';
import { openFolderDialog } from '@/utils/ipc';
import styles from './ScanDialog.module.css';

interface Props {
  onClose: () => void;
}

export default function ScanDialog({ onClose }: Props) {
  const scanLibrary = useLibraryStore((s) => s.scanLibrary);
  const refreshStatus = useLibraryStore((s) => s.refreshStatus);
  const scanning = useLibraryStore((s) => s.scanning);
  const error = useLibraryStore((s) => s.error);
  const [path, setPath] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Auto-focus + Esc close + Tab focus trap.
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
        onClose();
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
  }, [onClose]);

  const handleBrowse = async () => {
    const folder = await openFolderDialog();
    if (folder) setPath(folder);
  };

  const handleScan = async () => {
    if (!path.trim()) {
      setLocalError('请选择或输入文件夹路径');
      return;
    }
    setLocalError(null);
    try {
      await scanLibrary(path.trim());
      // Scan completed successfully — close the dialog.
      onClose();
    } catch (e) {
      setLocalError(String(e));
    }
  };

  // While scanning, poll status every 500ms so the UI reflects progress.
  useEffect(() => {
    if (!scanning) return;
    const id = window.setInterval(refreshStatus, 500);
    return () => window.clearInterval(id);
  }, [scanning, refreshStatus]);

  const displayError = localError || (scanning ? null : error);

  return (
    <div className={styles.overlay} onClick={scanning ? undefined : onClose}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-dialog-title"
      >
        <div id="scan-dialog-title" className={styles.title}>
          扫描媒体库
        </div>
        <div className={styles.description}>
          选择包含音频文件的文件夹，系统将递归扫描其中的所有音频文件并构建媒体库。
          扫描完成后可在专辑、艺术家、流派三个视图中浏览。
        </div>

        <div className={styles.pathRow}>
          <input
            type="text"
            className={styles.pathInput}
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="选择文件夹或输入路径..."
            disabled={scanning}
            aria-label="文件夹路径"
          />
          <button
            type="button"
            className={styles.browseBtn}
            onClick={handleBrowse}
            disabled={scanning}
          >
            浏览...
          </button>
        </div>

        {scanning && (
          <div className={styles.progress}>
            <span className={styles.spinner} aria-hidden="true" />
            正在扫描媒体库，请稍候...
          </div>
        )}

        {displayError && (
          <div className={styles.error} role="alert">
            {displayError}
          </div>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.btn} ${styles.secondary}`}
            onClick={onClose}
            disabled={scanning}
          >
            取消
          </button>
          <button
            type="button"
            className={styles.btn}
            onClick={handleScan}
            disabled={scanning || !path.trim()}
          >
            {scanning ? '扫描中...' : '开始扫描'}
          </button>
        </div>
      </div>
    </div>
  );
}
