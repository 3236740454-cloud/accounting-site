import { create } from 'zustand';

const LEFT_COLLAPSED_KEY = 'accounting:ui:leftCollapsed';

function readCollapsed(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(LEFT_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LEFT_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    /* 存储不可用时仅保留内存态 */
  }
}

export interface UiState {
  /** 桌面端左栏折叠为 56px 图标列（05 §3.1）。 */
  leftCollapsed: boolean;
  /** <1024 左侧抽屉是否打开。 */
  leftDrawerOpen: boolean;
  /** <1024 右侧面板抽屉是否打开。 */
  rightDrawerOpen: boolean;
  toggleLeftCollapsed: () => void;
  setLeftCollapsed: (collapsed: boolean) => void;
  openLeftDrawer: () => void;
  closeLeftDrawer: () => void;
  openRightDrawer: () => void;
  closeRightDrawer: () => void;
  closeDrawers: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  leftCollapsed: readCollapsed(),
  leftDrawerOpen: false,
  rightDrawerOpen: false,
  toggleLeftCollapsed: () =>
    set((s) => {
      const next = !s.leftCollapsed;
      writeCollapsed(next);
      return { leftCollapsed: next };
    }),
  setLeftCollapsed: (collapsed) => {
    writeCollapsed(collapsed);
    set({ leftCollapsed: collapsed });
  },
  openLeftDrawer: () => set({ leftDrawerOpen: true }),
  closeLeftDrawer: () => set({ leftDrawerOpen: false }),
  openRightDrawer: () => set({ rightDrawerOpen: true }),
  closeRightDrawer: () => set({ rightDrawerOpen: false }),
  closeDrawers: () => set({ leftDrawerOpen: false, rightDrawerOpen: false }),
}));
