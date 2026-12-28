import { create } from 'zustand';

/**
 * 四套可切换主题（南哥 2026-12-28 定：A/B/C/D 全部保留，右上角「主题」随时换）。
 * 主题是纯本地外观偏好：存 localStorage（key 见 THEME_STORAGE_KEY），不写服务端 settings。
 * 服务端 settings.theme（light/dark/system）按 02 契约保留，但不再驱动页面外观。
 */
export const THEME_IDS = ['paper', 'terminal', 'lobby', 'swiss'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = 'paper';
export const THEME_STORAGE_KEY = 'accounting:theme:v1';

export interface ThemeOption {
  id: ThemeId;
  /** 中文名（与 docs/previews/README.md 一致）。 */
  name: string;
  /** 英文名。 */
  latin: string;
  /** 一句话气质。 */
  hint: string;
  /** 三枚预览色（底 / 强调 / 墨或辅），仅用于切换器色块。 */
  swatch: readonly [string, string, string];
  /** 是否深色底（决定原生控件配色与 data-scheme）。 */
  dark: boolean;
}

export const THEMES: readonly ThemeOption[] = [
  { id: 'paper', name: '纸墨账簿', latin: 'Paper Ledger', hint: '暖纸 · 宋体 · 朱砂', swatch: ['#F4EEE2', '#9A2F1E', '#2B241B'], dark: false },
  { id: 'terminal', name: '数据终端', latin: 'Data Terminal', hint: '深墨 · 等宽 · 青绿', swatch: ['#0A0E13', '#4FD1C5', '#D6E2EE'], dark: true },
  { id: 'lobby', name: '游戏大厅', latin: 'Game Lobby', hint: '电光紫 · 圆角 · 金', swatch: ['#6C4DFF', '#FFC53D', '#EFEBFF'], dark: false },
  { id: 'swiss', name: '极简瑞士', latin: 'Swiss Minimal', hint: '红黑 · 直角 · 大字', swatch: ['#D0261A', '#111111', '#F2F2EF'], dark: false },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function themeById(id: ThemeId): ThemeOption {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

function readStoredTheme(): ThemeId {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_THEME;
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(raw) ? raw : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** 把主题写到 <html data-theme="...">；主题 token 由 tokens.css 的 [data-theme] 块接管。 */
export function applyTheme(id: ThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', id);
  document.documentElement.style.colorScheme = themeById(id).dark ? 'dark' : 'light';
}

/** 启动时（main.tsx 渲染前）调用，避免刷新后先闪一下默认主题。 */
export function initTheme(): ThemeId {
  const id = readStoredTheme();
  applyTheme(id);
  return id;
}

export interface ThemeState {
  theme: ThemeId;
  setTheme: (id: ThemeId) => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: readStoredTheme(),
  setTheme: (id) => {
    if (!isThemeId(id)) return;
    applyTheme(id);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      /* 存储不可用时仅保留内存态 */
    }
    set({ theme: id });
  },
}));

/** 跨标签页同步：其它标签页切主题后，本页跟着换（App 里挂一次）。 */
export function syncThemeAcrossTabs(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    if (isThemeId(event.newValue)) {
      applyTheme(event.newValue);
      useThemeStore.setState({ theme: event.newValue });
    }
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
