import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';
import { initTheme } from './stores/theme';
import { loadRuntimeConfig } from './lib/runtimeConfig';
import './styles/tokens.css';
import './styles/global.css';

// 在 React 首次渲染前把已选主题（A/B/C/D）写到 <html data-theme>，避免刷新闪默认主题。
initTheme();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root not found');

// 先读运行时配置（api-base.json），再渲染——保证首个 /api/me 就打到正确的 API 地址。
void loadRuntimeConfig().finally(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
});
