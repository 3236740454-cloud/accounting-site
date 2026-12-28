/**
 * Cloudflare Pages Functions 入口（T10）：把 apps/api 的真实 Hono app 挂到 /api/*。
 *
 * - 纯 Workers 运行时：不 import @hono/node-server / node:fs；DB 走 @neondatabase/serverless 的 HTTP 模式；
 * - 环境变量从 Pages 项目的 bindings（context.env）读取：
 *     DATABASE_URL（secret）、CRON_SECRET（secret）、CONTENT_BASE_URL（可选，内容仓库根地址）；
 * - 同一 isolate 内按 env 组合缓存 app 实例，使登录限速器与内容候选题缓存跨请求生效；
 * - 未配置 DATABASE_URL 时 app 仍可构建：/api/health 可用，其余需要 DB 的端点返回 500 INTERNAL。
 */
import type { SqlExecutor } from '@accounting/db';
import { createMemoryExecutor, neonExecutor } from '@accounting/db';
import { createApp } from '../../apps/api/src/app';
import { createContentCandidates } from '../../apps/api/src/candidates';

interface FunctionsEnv {
  DATABASE_URL?: string;
  CRON_SECRET?: string;
  CONTENT_BASE_URL?: string;
}

interface PagesContext {
  request: Request;
  env?: FunctionsEnv;
  next?: (input?: Request | string, init?: unknown) => Promise<Response>;
}

const DEFAULT_CONTENT_BASE_URL = 'https://accounting-site-content.pages.dev';

/** DATABASE_URL 缺省时的占位执行器：只有真正访问 DB 的请求才会失败（health 仍可用）。 */
function unavailableExecutor(message: string): SqlExecutor {
  return {
    async query() {
      throw new Error(message);
    },
    async transaction() {
      throw new Error(message);
    },
  };
}

type App = ReturnType<typeof createApp>;

const appCache = new Map<string, App>();

function getApp(env: FunctionsEnv): App {
  const databaseUrl = (env.DATABASE_URL ?? '').trim();
  const secret = env.CRON_SECRET ?? '';
  const contentBaseUrl = (env.CONTENT_BASE_URL ?? '').trim() || DEFAULT_CONTENT_BASE_URL;
  const key = `${databaseUrl}\u0000${secret}\u0000${contentBaseUrl}`;

  const cached = appCache.get(key);
  if (cached) return cached;

  // DATABASE_URL=memory:// → 进程内内存执行器（仅本地/预览联调，生产必须配真实 Neon 连接串）。
  const db: SqlExecutor = databaseUrl
    ? databaseUrl === 'memory://'
      ? createMemoryExecutor()
      : neonExecutor(databaseUrl)
    : unavailableExecutor('DATABASE_URL 未配置：请在 Cloudflare Pages 环境变量中设置后重新部署');

  const app = createApp({
    db,
    secret,
    candidates: createContentCandidates({ baseUrl: contentBaseUrl }),
  });

  // 防止 env 变更（例如重新部署）导致缓存无限增长。
  if (appCache.size >= 8) appCache.clear();
  appCache.set(key, app);
  return app;
}

/** Pages Functions 捕获所有 /api/* 请求，交给真实 Hono app 处理。 */
export const onRequest = (context: PagesContext): Response | Promise<Response> =>
  getApp(context.env ?? {}).fetch(context.request, context.env ?? {});
