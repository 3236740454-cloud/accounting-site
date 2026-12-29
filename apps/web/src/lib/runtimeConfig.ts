import { setApiBase } from './api';

/**
 * 启动前加载静态运行时配置：站点同目录的 `api-base.json`（Vite public/ 原样拷贝）。
 * 结构：{ "apiBase": "https://<隧道地址>" }；文件缺失/内容非法时静默回退到构建期 VITE_API_BASE。
 * 用途：GitHub Pages 静态前端 + 临时隧道 API，隧道换地址只改 api-base.json，不重建 bundle。
 */
export async function loadRuntimeConfig(): Promise<void> {
  try {
    const url = `${import.meta.env.BASE_URL}api-base.json`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return;
    const cfg: unknown = await res.json();
    if (cfg && typeof cfg === 'object' && 'apiBase' in cfg) {
      const apiBase = (cfg as { apiBase?: unknown }).apiBase;
      if (typeof apiBase === 'string') setApiBase(apiBase);
    }
  } catch {
    /* 保持构建期配置 */
  }
}
