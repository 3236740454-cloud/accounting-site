import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../../../lib/api';
import { describeApiError, safeNext } from '../errorText';

// 用可控的假 session 替代真实 store（不触网）。
const sessionMock = {
  status: 'anonymous' as 'anonymous' | 'authenticated' | 'unknown',
  login: vi.fn(),
  register: vi.fn(),
};

vi.mock('../../../stores/session', () => ({
  useSessionStore: (sel: (s: typeof sessionMock) => unknown) => sel(sessionMock),
}));

import { AuthForm } from '../AuthForm';
import { LoginPage } from '../LoginPage';
import { RegisterPage } from '../RegisterPage';

beforeEach(() => {
  sessionMock.status = 'anonymous';
  sessionMock.login.mockReset();
  sessionMock.register.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/settings" element={<div data-testid="route-settings">设置页</div>} />
        <Route path="/" element={<div data-testid="route-home">今日页</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('safeNext / describeApiError', () => {
  it('只接受站内绝对路径，拒绝外链与登录页回环', () => {
    expect(safeNext('/settings')).toBe('/settings');
    expect(safeNext('/subjects/accounting?kp=k1')).toBe('/subjects/accounting?kp=k1');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('/\\evil.example')).toBe('/');
    expect(safeNext('/login')).toBe('/');
    expect(safeNext('/register?next=/x')).toBe('/');
    expect(safeNext(null)).toBe('/');
    expect(safeNext('', '/fallback')).toBe('/fallback');
  });

  it('ApiError.code 映射为中文文案，未知 code 回退 message', () => {
    expect(describeApiError(new ApiClientError(401, 'BAD_CREDENTIALS', 'invalid'))).toBe('邮箱或密码不正确');
    expect(describeApiError(new ApiClientError(409, 'EMAIL_TAKEN', 'taken'))).toBe('该邮箱已注册，请直接登录');
    expect(describeApiError(new ApiClientError(0, 'NETWORK', 'fetch failed'))).toBe('网络连接失败，请检查网络后重试');
    expect(describeApiError(new ApiClientError(500, 'INTERNAL', 'boom'))).toBe('服务器开小差了，请稍后再试');
    expect(describeApiError(new ApiClientError(418, 'TEAPOT' as never, '服务端原话'))).toBe('服务端原话');
    expect(describeApiError(new Error('plain'), '兜底')).toBe('plain');
    expect(describeApiError('oops', '兜底')).toBe('兜底');
  });
});

describe('AuthForm 校验与提交', () => {
  it('登录模式空提交显示必填错误且不调用 onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<AuthForm mode="login" onSubmit={onSubmit} />);
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByText('请输入邮箱')).toBeInTheDocument();
    expect(screen.getByText('请输入密码')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-email')).toHaveAttribute('aria-invalid', 'true');
  });

  it('登录模式邮箱格式错误时提示', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<AuthForm mode="login" onSubmit={onSubmit} />);
    await user.type(screen.getByTestId('auth-email'), 'not-an-email');
    await user.type(screen.getByTestId('auth-password'), 'secret');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByText(/邮箱格式不正确/)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('登录模式提交合法值（邮箱去首尾空格）', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AuthForm mode="login" onSubmit={onSubmit} />);
    await user.type(screen.getByTestId('auth-email'), '  alice@example.com ');
    await user.type(screen.getByTestId('auth-password'), 'secret');
    await user.click(screen.getByTestId('auth-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'secret', displayName: undefined }));
  });

  it('注册模式要求昵称与至少 8 位密码', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<AuthForm mode="register" onSubmit={onSubmit} />);
    expect(screen.getByTestId('auth-displayName')).toBeInTheDocument();
    await user.type(screen.getByTestId('auth-email'), 'bob@example.com');
    await user.type(screen.getByTestId('auth-password'), '1234567');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByText('密码至少 8 位')).toBeInTheDocument();
    expect(screen.getByText('请输入昵称')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('注册模式合法提交带上 displayName', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AuthForm mode="register" onSubmit={onSubmit} />);
    await user.type(screen.getByTestId('auth-displayName'), '鲍勃');
    await user.type(screen.getByTestId('auth-email'), 'bob@example.com');
    await user.type(screen.getByTestId('auth-password'), '12345678');
    await user.click(screen.getByTestId('auth-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ email: 'bob@example.com', password: '12345678', displayName: '鲍勃' }));
  });

  it('onSubmit 抛 ApiClientError 时展示中文错误、解除 loading 且字段可再编辑', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new ApiClientError(401, 'BAD_CREDENTIALS', 'bad'));
    render(<AuthForm mode="login" onSubmit={onSubmit} />);
    await user.type(screen.getByTestId('auth-email'), 'alice@example.com');
    await user.type(screen.getByTestId('auth-password'), 'wrongpass');
    await user.click(screen.getByTestId('auth-submit'));
    const alert = await screen.findByTestId('auth-error');
    expect(alert).toHaveTextContent('邮箱或密码不正确');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('auth-submit')).not.toBeDisabled();
    expect(screen.getByTestId('auth-email')).not.toBeDisabled();
  });
});

describe('LoginPage / RegisterPage 路由集成', () => {
  it('登录成功跳转 next 指定页并传登录请求体', async () => {
    const user = userEvent.setup();
    sessionMock.login.mockResolvedValue(undefined);
    renderAt('/login?next=%2Fsettings');
    await user.type(screen.getByTestId('auth-email'), 'alice@example.com');
    await user.type(screen.getByTestId('auth-password'), 'secret');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByTestId('route-settings')).toBeInTheDocument();
    expect(sessionMock.login).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'secret' });
  });

  it('next 为外链时登录后回首页（防开放重定向）', async () => {
    const user = userEvent.setup();
    sessionMock.login.mockResolvedValue(undefined);
    renderAt('/login?next=%2F%2Fevil.example');
    await user.type(screen.getByTestId('auth-email'), 'alice@example.com');
    await user.type(screen.getByTestId('auth-password'), 'secret');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByTestId('route-home')).toBeInTheDocument();
  });

  it('登录失败展示服务端错误文案并留在登录页', async () => {
    const user = userEvent.setup();
    sessionMock.login.mockRejectedValue(new ApiClientError(401, 'BAD_CREDENTIALS', 'bad'));
    renderAt('/login');
    await user.type(screen.getByTestId('auth-email'), 'alice@example.com');
    await user.type(screen.getByTestId('auth-password'), 'secret');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByTestId('auth-error')).toHaveTextContent('邮箱或密码不正确');
    expect(screen.queryByTestId('route-home')).toBeNull();
  });

  it('注册成功（自动登录）后跳转 next', async () => {
    const user = userEvent.setup();
    sessionMock.register.mockResolvedValue(undefined);
    renderAt('/register?next=%2Fsettings');
    await user.type(screen.getByTestId('auth-displayName'), '新同学');
    await user.type(screen.getByTestId('auth-email'), 'new@example.com');
    await user.type(screen.getByTestId('auth-password'), '12345678');
    await user.click(screen.getByTestId('auth-submit'));
    expect(await screen.findByTestId('route-settings')).toBeInTheDocument();
    expect(sessionMock.register).toHaveBeenCalledWith({ email: 'new@example.com', password: '12345678', displayName: '新同学' });
  });

  it('已登录访问 /login 直接重定向到 next', async () => {
    sessionMock.status = 'authenticated';
    renderAt('/login?next=%2Fsettings');
    expect(await screen.findByTestId('route-settings')).toBeInTheDocument();
    expect(sessionMock.login).not.toHaveBeenCalled();
  });

  it('注册页保留 next 到登录链接', () => {
    renderAt('/register?next=%2Fsettings');
    const loginLink = screen.getByRole('link', { name: '去登录' });
    expect(loginLink).toHaveAttribute('href', '/login?next=%2Fsettings');
  });
});
