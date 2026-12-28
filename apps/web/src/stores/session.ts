import { create } from 'zustand';
import type {
  LoginRequest,
  RegisterRequest,
  SettingsDTO,
  SettingsPatch,
  UserDTO,
} from '@accounting/contracts';
import { DEFAULT_SETTINGS } from '@accounting/contracts';
import { ApiClientError, api } from '../lib/api';

export type SessionStatus = 'unknown' | 'loading' | 'authenticated' | 'anonymous' | 'error';

function mergeSettings(base: SettingsDTO | undefined, patch: Partial<SettingsDTO> | undefined): SettingsDTO {
  return { ...DEFAULT_SETTINGS, ...(base ?? {}), ...(patch ?? {}) };
}

export interface SessionState {
  status: SessionStatus;
  user: UserDTO | null;
  settings: SettingsDTO;
  error: string | null;
  /** 拉取当前会话（GET /api/me）。已有会话且非 force 时不重复请求。 */
  loadMe: (force?: boolean) => Promise<void>;
  login: (input: LoginRequest) => Promise<UserDTO>;
  register: (input: RegisterRequest) => Promise<UserDTO>;
  logout: () => Promise<void>;
  patchSettings: (patch: SettingsPatch) => Promise<SettingsDTO>;
  /** 仅更新本地设置（例如 TopBar 长按隐藏圆环后乐观同步）。 */
  applySettings: (patch: Partial<SettingsDTO>) => void;
  reset: () => void;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'unknown',
  user: null,
  settings: { ...DEFAULT_SETTINGS },
  error: null,

  loadMe: async (force = false) => {
    const current = get().status;
    if (!force && (current === 'loading' || current === 'authenticated')) return;
    set({ status: 'loading', error: null });
    try {
      const res = await api.getMe();
      set({
        status: 'authenticated',
        user: res.user,
        settings: mergeSettings(DEFAULT_SETTINGS, res.settings ?? res.user?.settings),
        error: null,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        set({ status: 'anonymous', user: null, error: null });
      } else if (err instanceof ApiClientError && err.status === 403) {
        set({ status: 'anonymous', user: null, error: null });
      } else {
        set({
          status: 'error',
          user: null,
          error: err instanceof Error && err.message ? err.message : '会话校验失败',
        });
      }
    }
  },

  login: async (input) => {
    const res = await api.login(input);
    set({
      status: 'authenticated',
      user: res.user,
      settings: mergeSettings(DEFAULT_SETTINGS, res.user.settings),
      error: null,
    });
    return res.user;
  },

  register: async (input) => {
    const res = await api.register(input);
    // 02 §3.1：注册成功即建立会话（响应带 user），按 02 响应自动登录。
    set({
      status: 'authenticated',
      user: res.user,
      settings: mergeSettings(DEFAULT_SETTINGS, res.user.settings),
      error: null,
    });
    return res.user;
  },

  logout: async () => {
    try {
      await api.logout();
    } catch {
      /* 网络失败也清本地会话，避免卡在已登录态 */
    }
    get().reset();
  },

  patchSettings: async (patch) => {
    const updated = await api.patchSettings(patch);
    const merged = mergeSettings(get().settings, updated);
    set((s) => ({
      settings: merged,
      user: s.user ? { ...s.user, settings: merged } : s.user,
    }));
    return merged;
  },

  applySettings: (patch) => {
    set((s) => {
      const merged = mergeSettings(s.settings, patch);
      return {
        settings: merged,
        user: s.user ? { ...s.user, settings: merged } : s.user,
      };
    });
  },

  reset: () =>
    set({
      status: 'anonymous',
      user: null,
      settings: { ...DEFAULT_SETTINGS },
      error: null,
    }),
}));
