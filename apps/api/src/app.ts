import { Hono } from 'hono';

/**
 * API 骨架（T00）。T03（db-api）在此挂载全部 /api/* 路由与鉴权中间件。
 */
export const app = new Hono();

app.get('/api/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));

export default app;
