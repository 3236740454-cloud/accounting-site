/**
 * Cloudflare Pages Functions 入口（T01 部署形态验证用探针）。
 *
 * 目的：验证 wrangler 能否把 workspace 依赖（@accounting/contracts / core / db）
 * 一并打进 Pages Functions 的 Worker 产物。
 * T10 集成时替换为 apps/api 的真实 Hono app 适配层（Worker 兼容入口）。
 */
import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import { FIXTURE_SETTINGS, HealthResponseSchema } from '@accounting/contracts';
import { toDayKey } from '@accounting/core';
import * as db from '@accounting/db';

const app = new Hono().basePath('/api');

app.get('/health', (c) => {
  const body = { ok: true as const, time: new Date().toISOString() };
  HealthResponseSchema.parse(body);
  return c.json({ ...body, runtime: 'pages-functions', dayKey: toDayKey(new Date()) });
});

app.get('/probe', (c) =>
  c.json({
    contracts: FIXTURE_SETTINGS,
    dbLoaded: typeof db === 'object',
    workspaceDeps: ['@accounting/contracts', '@accounting/core', '@accounting/db'],
  }),
);

export const onRequest = handle(app);
