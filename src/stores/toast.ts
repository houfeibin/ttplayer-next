import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'warn' | 'info';

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  duration: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: number) => void;
  clear: () => void;
}

let seq = 0;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (t) =>
    set((s) => {
      // 去重：队列中已存在相同 type+message 则跳过，防连续点击堆积
      const dup = s.toasts.find((x) => x.type === t.type && x.message === t.message);
      if (dup) return s;
      return { toasts: [...s.toasts, { ...t, id: ++seq }] };
    }),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
  clear: () => set({ toasts: [] }),
}));

const DEFAULT_DURATION = 3000;

/** 直调 API，供事件回调和 Promise.catch 中使用（无需 hook 上下文） */
export const toast = {
  success: (message: string, duration = DEFAULT_DURATION) =>
    useToastStore.getState().push({ type: 'success', message, duration }),
  error: (message: string, duration = DEFAULT_DURATION) =>
    useToastStore.getState().push({ type: 'error', message, duration }),
  warn: (message: string, duration = DEFAULT_DURATION) =>
    useToastStore.getState().push({ type: 'warn', message, duration }),
  info: (message: string, duration = DEFAULT_DURATION) =>
    useToastStore.getState().push({ type: 'info', message, duration }),
};

/** hook：组件内使用 */
export function useToast() {
  const dismiss = useToastStore((s) => s.dismiss);
  return { ...toast, dismiss };
}
