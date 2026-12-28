import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type SettingsDTO, type UserDTO } from '@accounting/contracts';

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    getMe: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    patchSettings: vi.fn(),
  },
}));

vi.mock('../../../lib/api', () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return { api: apiMock, ApiClientError };
});

import { useSessionStore } from '../../../stores/session';
import { SettingsPage } from '../SettingsPage';

const USER: UserDTO = {
  id: 'u1',
  email: 'nange@example.com',
  displayName: '南哥',
  createdAt: '2026-12-01T00:00:00.000Z',
  settings: { ...DEFAULT_SETTINGS },
} as UserDTO;

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/login" element={<div data-testid="login-route" />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiMock.getMe.mockReset();
  apiMock.logout.mockReset().mockResolvedValue(undefined);
  apiMock.patchSettings.mockReset();
  useSessionStore.setState({
    status: 'authenticated',
    user: USER,
    settings: { ...DEFAULT_SETTINGS },
    error: null,
  });
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({
    status: 'unknown',
    user: null,
    settings: { ...DEFAULT_SETTINGS },
    error: null,
  });
  vi.restoreAllMocks();
});

describe('SettingsPage', () => {
  it('显示账号信息与当前设置', () => {
    renderSettings();
    expect(screen.getByTestId('settings-displayName')).toHaveTextContent('南哥');
    expect(screen.getByTestId('settings-email')).toHaveTextContent('nange@example.com');
    expect(screen.getByTestId('settings-createdAt')).toHaveTextContent('2026-12-01T00:00:00.000Z');
    expect(screen.getByTestId('settings-recallMode')).toBeChecked();
    expect(screen.getByTestId('settings-showProgress')).toBeChecked();
    expect(screen.getByTestId('settings-theme-' + DEFAULT_SETTINGS.theme)).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('settings-targetRetention-value')).toHaveTextContent(
      `${Math.round(DEFAULT_SETTINGS.targetRetention * 100)}%`,
    );
  });

  it('切换 recallMode 调 patchSettings 并更新本地状态', async () => {
    const user = userEvent.setup();
    apiMock.patchSettings.mockImplementation(async (patch: Partial<SettingsDTO>) => ({
      ...DEFAULT_SETTINGS,
      ...patch,
    }));
    renderSettings();
    expect(screen.getByTestId('settings-recallMode')).toBeChecked();
    await user.click(screen.getByTestId('settings-recallMode'));
    await waitFor(() => expect(apiMock.patchSettings).toHaveBeenCalledWith({ recallMode: false }));
    await waitFor(() => expect(screen.getByTestId('settings-recallMode')).not.toBeChecked());
  });

  it('切换 showProgress 与主题（radio 语义）', async () => {
    const user = userEvent.setup();
    apiMock.patchSettings.mockImplementation(async (patch: Partial<SettingsDTO>) => ({
      ...DEFAULT_SETTINGS,
      ...patch,
    }));
    renderSettings();
    await user.click(screen.getByTestId('settings-showProgress'));
    await waitFor(() => expect(apiMock.patchSettings).toHaveBeenCalledWith({ showProgress: false }));

    await user.click(screen.getByTestId('settings-theme-dark'));
    await waitFor(() => expect(apiMock.patchSettings).toHaveBeenCalledWith({ theme: 'dark' }));
    await waitFor(() => expect(screen.getByTestId('settings-theme-dark')).toHaveAttribute('aria-checked', 'true'));
  });

  it('目标保留率滑块松手后提交（键盘/指针），值显示同步', async () => {
    apiMock.patchSettings.mockImplementation(async (patch: Partial<SettingsDTO>) => ({
      ...DEFAULT_SETTINGS,
      ...patch,
    }));
    renderSettings();
    const slider = screen.getByTestId('settings-targetRetention');
    fireEvent.change(slider, { target: { value: '0.8' } });
    expect(screen.getByTestId('settings-targetRetention-value')).toHaveTextContent('80%');
    fireEvent.keyUp(slider);
    await waitFor(() => expect(apiMock.patchSettings).toHaveBeenCalledWith({ targetRetention: 0.8 }));
  });

  it('保存失败时回滚/不更新本地设置（服务端拒绝）', async () => {
    const user = userEvent.setup();
    apiMock.patchSettings.mockRejectedValueOnce(new Error('boom'));
    renderSettings();
    await user.click(screen.getByTestId('settings-recallMode'));
    await waitFor(() => expect(apiMock.patchSettings).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('settings-recallMode')).toBeChecked();
  });

  it('退出登录调 api.logout 并跳转 /login', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByTestId('settings-logout'));
    await waitFor(() => expect(apiMock.logout).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('login-route')).toBeInTheDocument();
    expect(useSessionStore.getState().status).toBe('anonymous');
  });

  it('即使 logout 接口失败也清本地会话并跳转登录', async () => {
    const user = userEvent.setup();
    apiMock.logout.mockRejectedValueOnce(new Error('net down'));
    renderSettings();
    await user.click(screen.getByTestId('settings-logout'));
    expect(await screen.findByTestId('login-route')).toBeInTheDocument();
    expect(useSessionStore.getState().user).toBeNull();
  });
});
