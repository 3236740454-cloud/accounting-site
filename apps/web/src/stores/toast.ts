import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'error' | 'warn';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

export const TOAST_DURATION_MS = 3000;
const MAX_VISIBLE = 3;

interface ToastState {
  toasts: ToastItem[];
  push: (message: string, tone?: ToastTone) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let seq = 0;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (message, tone = 'info') => {
    seq += 1;
    const id = `toast-${seq}`;
    set((s) => ({ toasts: [...s.toasts, { id, message, tone }].slice(-MAX_VISIBLE) }));
    setTimeout(() => {
      if (get().toasts.some((t) => t.id === id)) {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }
    }, TOAST_DURATION_MS);
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}));

/** 命令式触发一条 Toast（组件外也可调用）。 */
export function toast(message: string, tone: ToastTone = 'info'): string {
  return useToastStore.getState().push(message, tone);
}
