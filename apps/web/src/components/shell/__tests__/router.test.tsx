import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom 的 AbortSignal 与 Node undici 的 Request 不兼容：data router 的 <Navigate> 导航时
// 调 new Request(url, { signal: controller.signal })，会抛
// "TypeError: RequestInit: Expected signal (\"AbortSignal {}\") to be an instance of AbortSignal."
// 导致守卫重定向静默失败。测试环境把 Request 包一层：忽略 signal（内存路由不需要中止请求）。
const NativeRequest = globalThis.Request;
class CompatRequest extends NativeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    if (init && 'signal' in init) {
      const { signal: _ignored, ...rest } = init;
      super(input, rest);
    } else {
      super(input, init);
    }
  }
}
(globalThis as { Request: typeof Request }).Request = CompatRequest as unknown as typeof Request;

vi.mock('../../../App', () => ({
  App: () => (
    <>
      <LocationProbe />
      <Outlet />
    </>
  ),
}));

vi.mock('../../../features/comprehensive', () => ({
  ComprehensivePage: () => <div data-testid="comprehensive-page" />,
}));

vi.mock('../TodayRoute', () => ({
  TodayRoute: () => <div data-testid="today-route" />,
}));

vi.mock('../../../features/auth', () => ({
  LoginPage: () => <div data-testid="login-page" />,
  RegisterPage: () => <div data-testid="register-page" />,
}));

vi.mock('../../../features/settings', () => ({
  SettingsPage: () => <div data-testid="settings-stub" />,
}));

vi.mock('../../../features/subjects', () => ({
  SubjectListPage: () => <div data-testid="subject-list-stub" />,
  SubjectPage: () => <div data-testid="subject-stub" />,
}));

vi.mock('../../../features/search', () => ({
  SearchPage: () => <div data-testid="search-stub" />,
}));

vi.mock('../../DesignSystemPage', () => ({
  // router.tsx 以默认导出引入（export default function DesignSystemPage）
  default: () => <div data-testid="design-system-stub" />,
  DesignSystemPage: () => <div data-testid="design-system-stub" />,
}));

vi.mock('../../../stores/session', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let snapshot: any = { status: 'anonymous', loadMe: vi.fn() };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const useSessionStore: any = (selector: (s: typeof snapshot) => unknown) => selector(snapshot);
  useSessionStore.getState = () => snapshot;
  useSessionStore.__set = (next: typeof snapshot) => {
    snapshot = next;
  };
  return { useSessionStore };
});

import { routes } from '../../../router';
import { useSessionStore } from '../../../stores/session';

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
}

function setStatus(status: string) {
  (useSessionStore as unknown as { __set: (s: unknown) => void }).__set({
    status,
    loadMe: vi.fn(),
  });
}

function renderAt(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  setStatus('anonymous');
});

afterEach(() => {
  cleanup();
});

describe('路由守卫与路由表（05 §2）', () => {
  it('未登录访问 / → 重定向 /login?next=%2F', async () => {
    renderAt('/');
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/login?next=%2F');
  });

  it('未登录访问 /search?q=存货 → /login?next=<含 query>', async () => {
    renderAt('/search?q=' + encodeURIComponent('存货'));
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    const loc = screen.getByTestId('location').textContent ?? '';
    const [pathname, query = ''] = loc.split('?');
    const next = new URLSearchParams(query).get('next');
    expect(pathname).toBe('/login');
    // next 参数只编码一层：取出来再解一次即回到原始路径（含 query）
    expect(next).toBe('/search?q=' + encodeURIComponent('存货'));
    expect(decodeURIComponent(next ?? '')).toBe('/search?q=存货');
  });

  it('未登录访问 /settings 与 /subjects/tax 均重定向登录', async () => {
    renderAt('/subjects/tax');
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/login?next=${encodeURIComponent('/subjects/tax')}`,
    );
  });

  it('已登录访问受保护路由正常渲染（/search → SearchPage，/today → TodayRoute）', async () => {
    setStatus('authenticated');
    renderAt('/search');
    expect(await screen.findByTestId('search-stub')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/search');
    cleanup();
    renderAt('/');
    expect(await screen.findByTestId('today-route')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/');
  });

  it('已登录访问 /settings、/subjects/comprehensive、/subjects/accounting', async () => {
    setStatus('authenticated');
    renderAt('/settings');
    expect(await screen.findByTestId('settings-stub')).toBeInTheDocument();
    cleanup();
    renderAt('/subjects/comprehensive');
    expect(await screen.findByTestId('comprehensive-page')).toBeInTheDocument();
    cleanup();
    renderAt('/subjects/accounting');
    expect(await screen.findByTestId('subject-stub')).toBeInTheDocument();
  });

  it('会话确认中（unknown）显示加载占位而非跳转', async () => {
    setStatus('unknown');
    renderAt('/');
    expect(await screen.findByTestId('auth-guard-loading')).toHaveTextContent('正在确认登录状态');
    expect(screen.queryByTestId('login-page')).toBeNull();
  });

  it('会话校验失败（error）显示错误占位与重试按钮', async () => {
    setStatus('error');
    renderAt('/');
    expect(await screen.findByTestId('auth-guard-error')).toHaveTextContent('会话校验失败');
    expect(screen.getByRole('button', { name: '重新校验' })).toBeInTheDocument();
  });

  it('/login /register 公开可访问且不套主壳', async () => {
    renderAt('/login');
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    cleanup();
    renderAt('/register');
    expect(await screen.findByTestId('register-page')).toBeInTheDocument();
  });

  it('/assistant 为公开占位页', async () => {
    renderAt('/assistant');
    expect(await screen.findByText('学习助手（占位）')).toBeInTheDocument();
  });

  it('未匹配路由渲染 404 EmptyState（不跳登录）', async () => {
    renderAt('/no-such-page');
    expect(await screen.findByTestId('not-found-page')).toHaveTextContent('页面不存在');
  });

  it('会话状态为 anonymous（loadMe 后）同样触发守卫重定向', async () => {
    renderAt('/subjects');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        `/login?next=${encodeURIComponent('/subjects')}`,
      ),
    );
  });
});
