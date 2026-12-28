import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { ToastViewport } from './components/Toast';
import { useSessionStore } from './stores/session';

/**
 * 应用根：启动时拉一次 /api/auth/me（会话 + settings），应用主题，挂全局 Toast。
 * 路由树见 router.tsx（login/register 在壳外，其余页面在 AppShell 内）。
 */
export function App() {
  const theme = useSessionStore((s) => s.settings.theme);

  useEffect(() => {
    void useSessionStore.getState().loadMe();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const apply = () => {
      const resolved = theme === 'system' ? (mq?.matches ? 'dark' : 'light') : theme;
      document.documentElement.setAttribute('data-theme', resolved);
    };
    apply();
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);

  return (
    <>
      <Outlet />
      <ToastViewport />
    </>
  );
}

export default App;
