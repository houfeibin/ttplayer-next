import { useEffect, useRef, useState } from 'react';
import styles from './CreatePlaylistDialog.module.css';

interface Props {
  mode: 'create' | 'rename';
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void> | void;
}

export default function CreatePlaylistDialog({ mode, initialName, onClose, onSubmit }: Props) {
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Auto-focus the input and select all text for quick renaming.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Focus trap: keep Tab focus within the dialog while open.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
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
  }, []);

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    await onSubmit(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const title = mode === 'create' ? '新建播放列表' : '重命名播放列表';

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-dialog-title"
      >
        <h3 id="playlist-dialog-title" className={styles.title}>
          {title}
        </h3>
        <input
          ref={inputRef}
          className={styles.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="播放列表名称"
          maxLength={64}
          aria-label="播放列表名称"
        />
        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onClose} type="button">
            取消
          </button>
          <button
            className={styles.confirmBtn}
            onClick={() => void handleSubmit()}
            disabled={!name.trim() || submitting}
            type="button"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
}
