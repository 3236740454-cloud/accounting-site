import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { ToastViewport } from './components/Toast';
import { useSessionStore } from './stores/session';
import { syncThemeAcrossTabs } from './stores/theme';

/**
 * 应用根：启动时拉一次 /api/auth/me（会话 + settings），挂全局 Toast。
 * 外观主题（A/B/C/D 四套，随时可换）由 stores/theme.ts 在 main.tsx 渲染前写入 <html data-theme>，
 * 服务端 settings.theme 按契约保留但不再驱动页面外观。
 * 路由树见 router.tsx（login/register 在壳外，其余页面在 AppShell 内）。
 */
export function App() {
  useEffect(() => {
    void useSessionStore.getState().loadMe();
  }, []);

  // 跨标签页同步主题：别处切了主题，本页立即跟着换。
  useEffect(() => syncThemeAcrossTabs(), []);

  return (
    <>
      <Outlet />
      <ToastViewport />
    </>
  );
}

export default App;
