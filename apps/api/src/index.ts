import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createMemoryExecutor, neonExecutor, type SqlExecutor } from '@accounting/db';
import { createApp } from './app';
import { createContentCandidates } from './candidates';

/**
 * Node 入口（仅 serve）：Workers/Pages Functions 入口不使用本文件。
 * 环境变量（见根 `.env.example`）：
 * - DATABASE_URL   Neon Postgres 连接串（缺省 → health 可用，其余端点 500 INTERNAL）；
 * - CRON_SECRET    /api/internal/cron/daily-roll 的 Bearer 令牌（缺省 → cron 一律 401）；
 * - PORT           监听端口，默认 8787；
 * - CONTENT_BASE_URL  可选：内容仓库根地址（自动推流候选 + 内容目录来源），默认内容站定稿地址；
 * - FEYNMAN_LLM_BASE_URL / FEYNMAN_LLM_API_KEY / FEYNMAN_LLM_MODEL  可选：费曼 AI 复盘上游（缺 key → 502 LLM_UNAVAILABLE）。
 */

/** 依次尝试加载 .env.local / .env（cwd 与仓库根各一份）；已存在的 process.env 优先，不覆盖。 */
function loadLocalEnvFiles(): void {
  const cwd = process.cwd();
  const candidates = [
    resolve(cwd, '.env.local'),
    resolve(cwd, '.env'),
    resolve(cwd, '../../.env.local'),
    resolve(cwd, '../../.env'),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch {
      // 解析失败不阻塞启动（缺变量时由各端点给出明确错误）。
    }
  }
}

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

/** DATABASE_URL 未配置时的占位执行器：只有真正访问 DB 的请求才会失败（health 仍可用）。 */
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

loadLocalEnvFiles();

const databaseUrl = readEnv('DATABASE_URL');
// 本地联调/E2E 逃生门：DATABASE_URL=memory:// 使用进程内内存执行器（重启即清空，仅限开发）。
const isMemoryDb = databaseUrl === 'memory://';
const db: SqlExecutor = databaseUrl
  ? isMemoryDb
    ? createMemoryExecutor()
    : neonExecutor(databaseUrl)
  : unavailableExecutor('DATABASE_URL 未配置：请在环境变量或 .env.local 中设置后重启 API');

const secret = readEnv('CRON_SECRET') ?? '';
const contentBaseUrl = readEnv('CONTENT_BASE_URL') ?? 'https://accounting-site-content.pages.dev';
const port = Number(readEnv('PORT') ?? 8787);

const app = createApp({
  db,
  secret,
  candidates: createContentCandidates({ baseUrl: contentBaseUrl }),
  contentBaseUrl,
  env: {
    CONTENT_BASE_URL: contentBaseUrl,
    FEYNMAN_LLM_BASE_URL: readEnv('FEYNMAN_LLM_BASE_URL'),
    FEYNMAN_LLM_API_KEY: readEnv('FEYNMAN_LLM_API_KEY'),
    FEYNMAN_LLM_MODEL: readEnv('FEYNMAN_LLM_MODEL'),
    CORS_ORIGIN: readEnv('CORS_ORIGIN'),
    COOKIE_SAMESITE: readEnv('COOKIE_SAMESITE'),
  },
});

serve({ fetch: app.fetch, port }, (info) => {
  // eslint-disable-next-line no-console
  console.log(
    `[api] listening on http://localhost:${info.port}` +
      (databaseUrl
        ? isMemoryDb
          ? ' (DATABASE_URL=memory:// 内存执行器：数据重启即清空，仅限本地联调)'
          : ''
        : ' (DATABASE_URL 未配置：health 可用，其余端点将返回 500)') +
      (secret ? '' : ' (CRON_SECRET 未配置：cron 端点一律 401)'),
  );
});
