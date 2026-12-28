import { Hono } from 'hono';
import { toDayKey } from '@accounting/core';
import type { CronDailyRollResponse, HealthResponse } from '@accounting/contracts';
import { usersRepo } from '@accounting/db';
import { parseSettings } from '../auth';
import type { AppDeps } from '../deps';
import { ensureDailyQueueForUser } from '../ensure';
import { unauthorized } from '../errors';
import type { AppEnv } from '../types';

/** 常量时间比较（长度不同直接 false；逐字节 XOR 累积，不因内容差异提前返回）。 */
function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export function internalRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /** GET /api/health：无鉴权。 */
  r.get('/health', (c) => {
    const payload: HealthResponse = { ok: true, time: deps.clock().toISOString() };
    return c.json(payload, 200);
  });

  /**
   * POST /api/internal/cron/daily-roll：Authorization: Bearer $CRON_SECRET。
   * 错 secret（含未配置 secret 的空串）→ 401；正确 → 为全体用户 ensure 今日队列（幂等）。
   */
  r.post('/internal/cron/daily-roll', async (c) => {
    const expected = deps.secret;
    const provided = c.req.header('authorization') ?? '';
    if (expected === '' || !timingSafeEqualStr(provided, `Bearer ${expected}`)) {
      throw unauthorized('invalid cron secret');
    }

    const now = deps.clock();
    const dayKey = toDayKey(now);
    const users = await usersRepo.listUsers(deps.db);
    const candidates = await deps.candidates();

    let added = 0;
    let evicted = 0;
    for (const user of users) {
      const settings = parseSettings(user.settings);
      const outcome = await ensureDailyQueueForUser(deps.db, { id: user.id, settings }, now, candidates);
      added += outcome.added;
      evicted += outcome.evicted;
    }

    const payload: CronDailyRollResponse = { dayKey, users: users.length, added, evicted };
    return c.json(payload, 200);
  });

  return r;
}
