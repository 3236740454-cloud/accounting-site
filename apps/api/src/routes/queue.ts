import { Hono } from 'hono';
import { toDayKey } from '@accounting/core';
import {
  QueueAddRequestSchema,
  QueueServeRequestSchema,
  QueueSkipRequestSchema,
  type QueueItemDTO,
  type TodayDTO,
} from '@accounting/contracts';
import { dayKeyOf, feedRepo, queueRepo, queueItemState, statsRepo, usersRepo } from '@accounting/db';
import type { QueueJoinedRow } from '@accounting/db';
import { parseSettings } from '../auth';
import type { AppDeps } from '../deps';
import { ensureDailyQueueForUser } from '../ensure';
import { notFound, unauthorized } from '../errors';
import { isUuid, parseBody } from '../http';
import type { AppEnv } from '../types';

/** 队列视图行（queue.today_view / queue.pending_by_question）→ QueueItemDTO。 */
export function joinedRowToDTO(row: QueueJoinedRow): QueueItemDTO {
  return {
    queueItemId: row.id,
    questionId: row.question_id,
    origin: row.origin as QueueItemDTO['origin'],
    dayKey: dayKeyOf(row.day_key),
    status: row.status as QueueItemDTO['status'],
    state: queueItemState(row),
  };
}

export function queueRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /** GET /api/queue/today：隐式 ensure（幂等）后返回 TodayDTO。 */
  r.get('/queue/today', async (c) => {
    const userId = c.get('userId');
    const now = deps.clock();
    const dayKey = toDayKey(now);
    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');
    const settings = parseSettings(user.settings);

    const candidates = await deps.candidates();
    await ensureDailyQueueForUser(deps.db, { id: userId, settings }, now, candidates);

    const [rows, counts] = await Promise.all([
      queueRepo.todayView(deps.db, { userId, dayKey }),
      statsRepo.dayCounts(deps.db, { userId, dayKey }),
    ]);
    const items = rows.map(joinedRowToDTO);
    const pendingCount = items.reduce((acc, item) => acc + (item.status === 'pending' ? 1 : 0), 0);
    const payload: TodayDTO = {
      dayKey,
      cap: settings.dailyCap,
      answeredToday: Number(counts.answered),
      pendingCount,
      serverNow: now.toISOString(),
      items,
    };
    return c.json(payload, 200);
  });

  /** POST /api/queue/add：手动入队（pin/search/mistake）——幂等，已 pending 返回已有。 */
  r.post('/queue/add', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, QueueAddRequestSchema);
    const now = deps.clock();
    const dayKey = toDayKey(now);

    const existing = await queueRepo.pendingByQuestion(deps.db, { userId, questionId: body.questionId });
    if (existing) return c.json({ item: joinedRowToDTO(existing) }, 200);

    const inserted = await queueRepo.insertPending(deps.db, {
      userId,
      questionId: body.questionId,
      dayKey,
      origin: body.origin,
      position: 0,
      now: now.toISOString(),
    });

    // 无论本次插入成功，还是并发下 ON CONFLICT DO NOTHING 返回 null，都重读 pending 行拿完整 DTO（含 state）。
    const row = await queueRepo.pendingByQuestion(deps.db, { userId, questionId: body.questionId });
    if (row) return c.json({ item: joinedRowToDTO(row) }, 200);
    if (inserted) {
      const fallback: QueueItemDTO = {
        queueItemId: inserted.id,
        questionId: body.questionId,
        origin: body.origin,
        dayKey,
        status: 'pending',
        state: null,
      };
      return c.json({ item: fallback }, 200);
    }
    throw new Error('queue add failed: pending row disappeared');
  });

  /** POST /api/queue/skip：pending → skipped（不写 review_logs，不记 answered）。 */
  r.post('/queue/skip', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, QueueSkipRequestSchema);
    if (!isUuid(body.queueItemId)) throw notFound('队列项不存在');
    const now = deps.clock();
    const ok = await queueRepo.skipQueueItem(deps.db, {
      userId,
      queueItemId: body.queueItemId,
      now: now.toISOString(),
    });
    if (!ok) throw notFound('队列项不存在');
    return c.json({ ok: true as const }, 200);
  });

  /** POST /api/queue/serve：记录一次曝光（feed_events.impression），仅限自己的队列项。 */
  r.post('/queue/serve', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, QueueServeRequestSchema);
    if (!isUuid(body.queueItemId)) throw notFound('队列项不存在');
    const row = await queueRepo.findQueueItem(deps.db, { queueItemId: body.queueItemId, userId });
    if (!row) throw notFound('队列项不存在');
    const now = deps.clock();
    await feedRepo.insertFeedEvent(deps.db, {
      userId,
      questionId: row.question_id,
      queueItemId: row.id,
      eventType: 'impression',
      dwellMs: null,
      dayKey: toDayKey(now),
      now: now.toISOString(),
    });
    return c.json({ ok: true as const }, 200);
  });

  return r;
}
