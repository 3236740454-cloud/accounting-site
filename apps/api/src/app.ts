import { Hono } from 'hono';
import type { QueueCandidate } from '@accounting/core';
import type { SqlExecutor } from '@accounting/db';
import { authMiddleware, isPublicApiPath } from './auth';
import { createContentDirectoryProvider, type ContentDirectoryProvider } from './directory';
import type { AppDeps } from './deps';
import { DEFAULT_LLM_TIMEOUT_MS } from './llm';
import type { AppBindings, AppEnv } from './types';
import { HttpError, errorResponse } from './errors';
import { authRoutes, meRoutes } from './routes/auth';
import { internalRoutes } from './routes/internal';
import { feynmanRoutes } from './routes/feynman';
import { insightsRoutes } from './routes/insights';
import { pinsRoutes } from './routes/pins';
import { queueRoutes } from './routes/queue';
import { reviewRoutes } from './routes/review';
import { settingsRoutes } from './routes/settings';
import { statsRoutes } from './routes/stats';
import { studyRoutes } from './routes/study';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  createLoginRateLimiter,
  type LoginRateLimiter,
} from './security';

/**
 * createApp 的参数（T03 契约；仅供测试/入口注入，生产入口在 src/index.ts）。
 * - db：SqlExecutor（neonExecutor(DATABASE_URL) 或 createMemoryExecutor()）；
 * - now：时钟，默认系统时间（测试可固定到某个 Asia/Shanghai 日）；
 * - secret：CRON_SECRET；空串表示未配置（cron 端点一律 401）；
 * - candidates：自动推流候选 provider，默认空候选（ensure 仍可跑，仅无新题）；
 * - iterations：PBKDF2 迭代次数，默认 100000（测试可调低以加速）；
 * - limiter：登录失败限速器，默认 10 次 / 15 分钟 / IP → 429 RATE_LIMITED；
 * - directory：内容目录 provider（v2 复盘/遗忘曲线用），默认按 contentBaseUrl 抓内容仓库；
 * - contentBaseUrl：内容仓库基址，默认内容站定稿地址；
 * - env：静态环境（Workers 下请求 c.env 的同名键优先）；FEYNMAN_LLM_* / CONTENT_BASE_URL；
 * - llmFetch：LLM 请求的 fetch（测试 mock），默认全局 fetch；
 * - llmTimeoutMs：LLM 请求超时（毫秒），默认 30000。
 */
export const DEFAULT_CONTENT_BASE_URL = 'https://accounting-site-content.pages.dev';

export interface CreateAppOptions {
  db: SqlExecutor;
  now?: () => Date;
  secret?: string;
  candidates?: () => Promise<QueueCandidate[]>;
  iterations?: number;
  limiter?: LoginRateLimiter;
  directory?: ContentDirectoryProvider;
  contentBaseUrl?: string;
  env?: AppBindings;
  llmFetch?: typeof fetch;
  llmTimeoutMs?: number;
}

/** 把 CreateAppOptions 规整为 AppDeps（全部字段必填）。 */
export function buildAppDeps(options: CreateAppOptions): AppDeps {
  return {
    db: options.db,
    clock: options.now ?? (() => new Date()),
    secret: options.secret ?? '',
    iterations: options.iterations ?? DEFAULT_PBKDF2_ITERATIONS,
    candidates: options.candidates ?? (async () => []),
    limiter:
      options.limiter ??
      createLoginRateLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 }),
    directory: options.directory ?? createContentDirectoryProvider(),
    contentBaseUrl: options.contentBaseUrl ?? DEFAULT_CONTENT_BASE_URL,
    env: options.env ?? {},
    llmFetch: options.llmFetch,
    llmTimeoutMs: options.llmTimeoutMs ?? DEFAULT_LLM_TIMEOUT_MS,
  };
}

/**
 * 纯 Hono app 工厂（不 import @hono/node-server，Workers/Node 通用）。
 *
 * 路由布局（02 §3）：
 * - 公开：/api/auth/*（register / login / logout 自校验）、/api/health、/api/internal/*（Bearer secret）；
 * - 其余 /api/*：sid 鉴权，未登录 → 401 UNAUTHORIZED；
 * - 所有 GET/HEAD 响应带 Cache-Control: no-store；
 * - 统一错误体 { error: { code, message, details? } }（HttpError → onError；未预期 → 500 INTERNAL）。
 */
export function createApp(options: CreateAppOptions): Hono<AppEnv> {
  const deps = buildAppDeps(options);
  const app = new Hono<AppEnv>();

  // 所有 GET/HEAD 响应统一 no-store（读路径是用户私有数据）。错误响应由 errorResponse 自带 no-store。
  app.use('*', async (c, next) => {
    await next();
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      c.header('Cache-Control', 'no-store');
    }
  });

  // 鉴权中间件：除公开路径外，全部 /api/* 都要求有效 sid cookie。
  const requireAuth = authMiddleware(deps);
  app.use('/api/*', (c, next) => {
    if (isPublicApiPath(c.req.method, c.req.path)) return next();
    return requireAuth(c, next);
  });

  app.route('/api/auth', authRoutes(deps));
  app.route('/api', meRoutes(deps));
  app.route('/api', studyRoutes(deps));
  app.route('/api', queueRoutes(deps));
  app.route('/api', reviewRoutes(deps));
  app.route('/api', statsRoutes(deps));
  app.route('/api', settingsRoutes(deps));
  app.route('/api', pinsRoutes(deps));
  app.route('/api', insightsRoutes(deps));
  app.route('/api', feynmanRoutes(deps));
  app.route('/api', internalRoutes(deps));

  app.notFound(() => errorResponse(404, 'NOT_FOUND', 'resource not found'));

  app.onError((err) => {
    if (err instanceof HttpError) {
      return errorResponse(err.status, err.code, err.message, err.details);
    }
    // 未预期错误：服务端留日志，响应不泄露堆栈/内部细节。
    // eslint-disable-next-line no-console
    console.error('[api] unhandled error:', err);
    return errorResponse(500, 'INTERNAL', 'internal server error');
  });

  return app;
}

export default createApp;
