import { ensureQueue, toDayKey, type QueueCandidate } from '@accounting/core';
import type { CardStateDTO, SettingsDTO } from '@accounting/contracts';
import { SQL, cardStateFromRow, queueItemFromRow, queueRepo, sql } from '@accounting/db';
import type { SqlExecutor } from '@accounting/db';

/**
 * 服务端 ensure 服务（03 §4 / 02 §3.3）：读当日状态 → 调 @accounting/core 的纯函数
 * ensureQueue → 把 toInsert / toEvict 在一个事务里落库。
 *
 * 幂等（I-06）：重复调用时 pending 与今日条目都已存在 → toInsert 为空 → 不再写库。
 */

export interface EnsureOutcome {
  dayKey: string;
  added: number;
  evicted: number;
}

export interface EnsureUser {
  id: string;
  settings: SettingsDTO;
}

export async function ensureDailyQueueForUser(
  db: SqlExecutor,
  user: EnsureUser,
  now: Date,
  candidates: QueueCandidate[],
): Promise<EnsureOutcome> {
  const dayKey = toDayKey(now);
  const [pendingRows, todayRows, answeredIds, stateRows] = await Promise.all([
    queueRepo.listPending(db, user.id),
    queueRepo.listTodayAll(db, { userId: user.id, dayKey }),
    queueRepo.answeredTodayIds(db, { userId: user.id, dayKey }),
    queueRepo.listQuestionStates(db, user.id),
  ]);

  const states: Record<string, CardStateDTO> = {};
  for (const row of stateRows) states[row.question_id] = cardStateFromRow(row);

  const plan = ensureQueue({
    dayKey,
    settings: user.settings,
    pending: pendingRows.map(queueItemFromRow),
    todayItems: todayRows.map(queueItemFromRow),
    answeredTodayQuestionIds: answeredIds,
    states,
    candidates,
    now,
  });

  if (plan.toInsert.length === 0 && plan.toEvict.length === 0) {
    return { dayKey, added: 0, evicted: 0 };
  }

  const nowIso = now.toISOString();
  const statements = [];
  plan.toInsert.forEach((insertion, index) => {
    // created_at 递增 1ms：队列展示按 (created_at, id) 排序，保持 core 给出的「到期复习在前、新题在后」顺序。
    const createdAt = new Date(now.getTime() + index).toISOString();
    statements.push(
      sql(SQL.queueInsertPending, [user.id, insertion.questionId, dayKey, insertion.origin, index, createdAt]),
    );
  });
  for (const queueItemId of plan.toEvict) {
    statements.push(sql(SQL.queueEvict, [user.id, queueItemId, nowIso]));
  }

  const results = await db.transaction<Record<string, unknown>>(statements);
  let added = 0;
  let evicted = 0;
  for (let i = 0; i < plan.toInsert.length; i += 1) {
    if (results[i] !== undefined && results[i].length > 0) added += 1;
  }
  for (let j = 0; j < plan.toEvict.length; j += 1) {
    const rows = results[plan.toInsert.length + j];
    if (rows !== undefined && rows.length > 0) evicted += 1;
  }
  return { dayKey, added, evicted };
}
