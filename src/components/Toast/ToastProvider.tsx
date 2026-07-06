import { useEffect, useRef } from 'react';
import { useToastStore, type ToastItem } from '@/stores/toast';
import styles from './ToastProvider.module.css';

const TYPE_CLASS: Record<ToastItem['type'], string> = {
  success: styles.success,
  error: styles.error,
  warn: styles.warn,
  info: styles.info,
};

function ToastRow({ toast }: { toast: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const timerRef = useRef<number>(0);

  useEffect(() => {
    timerRef.current = window.setTimeout(() => dismiss(toast.id), toast.duration);
    return () => window.clearTimeout(timerRef.current);
  }, [dismiss, toast.id, toast.duration]);

  const clear = () => window.clearTimeout(timerRef.current);
  const restart = () => {
    timerRef.current = window.setTimeout(() => dismiss(toast.id), toast.duration);
  };

  return (
    <div
      className={`${styles.toast} ${TYPE_CLASS[toast.type]}`}
      onMouseEnter={clear}
      onMouseLeave={restart}
      onClick={() => dismiss(toast.id)}
      role="alert"
    >
      <span>{toast.message}</span>
    </div>
  );
}

export default function ToastProvider() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div className={styles.container} role="status" aria-live="polite">
      {toasts.map((t) => (
        <ToastRow key={t.id} toast={t} />
      ))}
    </div>
  );
}
