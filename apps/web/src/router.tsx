import type { ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation, type RouteObject } from 'react-router-dom';
import { App } from './App';
import { AppShell } from './components/shell/AppShell';
import { AssistantPage, NotFoundPage } from './components/shell/RoutePages';
import { TodayRoute } from './components/shell/TodayRoute';
import DesignSystemPage from './components/DesignSystemPage';
import { useSessionStore } from './stores/session';
import { LoginPage, RegisterPage } from './features/auth';
import { SettingsPage } from './features/settings';
import { SubjectListPage, SubjectPage } from './features/subjects';
import { SearchPage } from './features/search';
import { ComprehensivePage } from './features/comprehensive';
import { InsightsPage } from './features/insights';
import { FeynmanPage } from './features/feynman';
import { KbPage } from './features/kb';

/** 路由守卫：未登录 → /login?next=<原路径>；会话确认中 → 占位加载屏。 */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const status = useSessionStore((s) => s.status);
  const location = useLocation();

  if (status === 'unknown') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="auth-guard-loading"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
          padding: 'var(--sp-6)',
          color: 'var(--c-text-muted)',
          fontSize: 'var(--fs-sm)',
        }}
      >
        <p style={{ margin: 0 }}>正在确认登录状态…</p>
      </div>
    );
  }
  if (status === 'anonymous') {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (status === 'error') {
    return (
      <div
        role="alert"
        data-testid="auth-guard-error"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--sp-3)',
          minHeight: '60vh',
          padding: 'var(--sp-6)',
          color: 'var(--c-text-muted)',
          fontSize: 'var(--fs-sm)',
        }}
      >
        <p style={{ margin: 0 }}>会话校验失败，请检查网络后重试。</p>
        <button
          type="button"
          onClick={() => void useSessionStore.getState().loadMe(true)}
          style={{
            border: '1px solid var(--c-border)',
            borderRadius: 'var(--r-md)',
            background: 'var(--c-surface)',
            color: 'var(--c-text)',
            padding: '6px 14px',
            cursor: 'pointer',
          }}
        >
          重新校验
        </button>
      </div>
    );
  }
  return <>{children ?? <Outlet />}</>;
}

const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [{ path: 'design-system', element: <DesignSystemPage /> }]
  : [];

/** 路由表（05 §2）。导出 routes 供单测用 createMemoryRouter(routes) 挂载。 */
export const routes: RouteObject[] = [
  {
    element: <App />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      {
        path: '/',
        element: <AppShell />,
        children: [
          {
            index: true,
            element: (
              <RequireAuth>
                <TodayRoute />
              </RequireAuth>
            ),
          },
          {
            path: 'subjects',
            element: (
              <RequireAuth>
                <SubjectListPage />
              </RequireAuth>
            ),
          },
          {
            // 注意：静态段优先于 :subjectId，综合素质页走 graph-3d 的 ComprehensivePage
            path: 'subjects/comprehensive',
            element: (
              <RequireAuth>
                <ComprehensivePage />
              </RequireAuth>
            ),
          },
          {
            path: 'subjects/:subjectId',
            element: (
              <RequireAuth>
                <SubjectPage />
              </RequireAuth>
            ),
          },
          {
            path: 'search',
            element: (
              <RequireAuth>
                <SearchPage />
              </RequireAuth>
            ),
          },
          {
            path: 'insights',
            element: (
              <RequireAuth>
                <InsightsPage />
              </RequireAuth>
            ),
          },
          {
            path: 'feynman',
            element: (
              <RequireAuth>
                <FeynmanPage />
              </RequireAuth>
            ),
          },
          {
            path: 'kb',
            element: (
              <RequireAuth>
                <KbPage />
              </RequireAuth>
            ),
          },
          {
            path: 'settings',
            element: (
              <RequireAuth>
                <SettingsPage />
              </RequireAuth>
            ),
          },
          { path: 'assistant', element: <AssistantPage /> },
          ...devRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

/**
 * 部署在子路径时（GitHub Pages 为 /accounting-site/）用 Vite 的 BASE_URL 作为路由 basename。
 * 根路径部署时 basename 为 '/'。
 */
export const routerBasename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/';

export const router = createBrowserRouter(routes, { basename: routerBasename });
