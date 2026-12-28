import type { QueueCandidate } from '@accounting/core';
import type { SqlExecutor } from '@accounting/db';
import type { ContentDirectoryProvider } from './directory';
import type { LoginRateLimiter } from './security';
import type { AppBindings } from './types';

/** createApp 解析后的运行时依赖（测试可逐项注入）。 */
export interface AppDeps {
  db: SqlExecutor;
  /** 时钟：一律通过它取当前时间，便于测试固定日期。 */
  clock: () => Date;
  /** CRON_SECRET（空串表示未配置 → cron 端点一律 401）。 */
  secret: string;
  /** PBKDF2 迭代次数（生产 100000；测试可调低加速）。 */
  iterations: number;
  /** 自动推流候选 provider（内容仓库已发布且置信度达标的题目）。 */
  candidates: () => Promise<QueueCandidate[]>;
  /** 登录失败限速器。 */
  limiter: LoginRateLimiter;
  /** 内容目录（题目→知识点 / 知识点标题学科），复盘与遗忘曲线用；永不抛错（失败回退缓存/空目录）。 */
  directory: ContentDirectoryProvider;
  /** 内容仓库基址（Node 入口从 CONTENT_BASE_URL 读；Workers 下 c.env.CONTENT_BASE_URL 优先）。 */
  contentBaseUrl: string;
  /** 静态环境（Node 入口收集的 FEYNMAN_LLM_* 等）；请求上的 c.env 同名键优先。 */
  env: AppBindings;
  /** LLM 请求的 fetch（测试注入 mock）；缺省用全局 fetch。 */
  llmFetch?: typeof fetch;
  /** LLM 请求超时（毫秒），默认 30000。 */
  llmTimeoutMs: number;
}

/** 合并静态环境与请求环境（c.env 同名键优先；非对象视作空）。 */
export function resolveRequestEnv(deps: AppDeps, cEnv: unknown): AppBindings {
  const fromRequest =
    typeof cEnv === 'object' && cEnv !== null && !Array.isArray(cEnv)
      ? (cEnv as AppBindings)
      : {};
  return { ...deps.env, ...fromRequest };
}

/** 内容仓库基址：c.env.CONTENT_BASE_URL → deps.env.CONTENT_BASE_URL → deps.contentBaseUrl。 */
export function resolveContentBaseUrl(deps: AppDeps, cEnv: unknown): string {
  const env = resolveRequestEnv(deps, cEnv);
  const value = env.CONTENT_BASE_URL;
  return typeof value === 'string' && value !== '' ? value : deps.contentBaseUrl;
}
