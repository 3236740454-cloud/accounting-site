import { create } from 'zustand';

/** 默认每日推流预算（05 §3.1：圆环显示 n/150；真实 cap 以 /api/stats/today 为准）。 */
export const DEFAULT_DAILY_CAP = 150;

interface ProgressState {
  answered: number;
  cap: number;
  /** 是否已从服务端取到过真实数值。 */
  loaded: boolean;
  setProgress: (answered: number, cap?: number) => void;
  setAnswered: (answered: number) => void;
  reset: () => void;
}

export const useProgressStore = create<ProgressState>((set) => ({
  answered: 0,
  cap: DEFAULT_DAILY_CAP,
  loaded: false,
  setProgress: (answered, cap) =>
    set((s) => ({
      answered: Number.isFinite(answered) ? Math.max(0, answered) : s.answered,
      cap: typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? cap : s.cap,
      loaded: true,
    })),
  setAnswered: (answered) =>
    set(() => ({ answered: Number.isFinite(answered) ? Math.max(0, answered) : 0 })),
  reset: () => set({ answered: 0, cap: DEFAULT_DAILY_CAP, loaded: false }),
}));
