import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  // 默认代理到 8787（06 契约）；若本机 8787 被其他服务占用，可通过 VITE_API_PROXY_TARGET 覆盖。
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8787';

  return {
    // 部署根路径：.env.<mode> 里的 VITE_BASE（GitHub Pages 用 /accounting-site/），默认 '/'。
    base: env.VITE_BASE || '/',
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
    },
  };
});
