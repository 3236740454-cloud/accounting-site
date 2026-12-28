import type { QueueCandidate } from '@accounting/core';
import type { SqlExecutor } from '@accounting/db';
import type { LoginRateLimiter } from './security';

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
}
