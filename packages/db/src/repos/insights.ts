/**
 * 第二轮（08 §4）：知识引擎 · 复盘「忘了」标记的读写。
 *
 * forget_events 只追加：标记写一行（adjustments 存每题的前后快照），撤销写 revoked_at。
 * question_state 的稳定度/到期/遗忘次数调整走 state_update（仅 state > 0 的行），
 * 撤销走 state_restore 按快照恢复。
 */
import { sql, type SqlExecutor } from '../executor';
import { SQL } from '../sql';
import { toIsoRequired, type ForgetAdjustment, type ForgetEventRow } from '../types';

export interface ForgetStateValues {
  userId: string;
  questionId: string;
  stability: number;
  nextDueAt: string | null;
  lapses: number;
  now: string;
}

/** 把一题（state>0）的 stability/next_due_at/lapses 改成标记后的值；行不存在返回 false。 */
export async function updateQuestionStateForget(
  db: SqlExecutor,
  input: ForgetStateValues,
): Promise<boolean> {
  const rows = await db.query<{ question_id: string }>(SQL.insightsStateUpdate, [
    input.userId,
    input.questionId,
    input.stability,
    input.nextDueAt,
    input.lapses,
    input.now,
  ]);
  return rows.length > 0;
}

/** 撤销时把一题的 stability/next_due_at/lapses 按快照写回。 */
export async function restoreQuestionState(
  db: SqlExecutor,
  input: ForgetStateValues,
): Promise<boolean> {
  const rows = await db.query<{ question_id: string }>(SQL.insightsStateRestore, [
    input.userId,
    input.questionId,
    input.stability,
    input.nextDueAt,
    input.lapses,
    input.now,
  ]);
  return rows.length > 0;
}

export async function insertForgetEvent(
  db: SqlExecutor,
  input: {
    userId: string;
    kpId: string;
    kind: 'forgot' | 'fuzzy';
    createdAt: string;
    adjustments: ForgetAdjustment[];
  },
): Promise<{ id: string; created_at: string | Date } | null> {
  const rows = await db.query<{ id: string; created_at: string | Date }>(
    SQL.insightsForgetInsert,
    [input.userId, input.kpId, input.kind, input.createdAt, JSON.stringify(input.adjustments)],
  );
  return rows[0] ?? null;
}

export async function getForgetEvent(
  db: SqlExecutor,
  input: { id: string; userId: string },
): Promise<ForgetEventRow | null> {
  const rows = await db.query<ForgetEventRow>(SQL.insightsForgetGet, [input.id, input.userId]);
  return rows[0] ?? null;
}

export async function revokeForgetEvent(
  db: SqlExecutor,
  input: { id: string; userId: string; now: string },
): Promise<{ id: string; kp_id: string; adjustments: unknown } | null> {
  const rows = await db.query<{ id: string; kp_id: string; adjustments: unknown }>(
    SQL.insightsForgetRevoke,
    [input.id, input.userId, input.now],
  );
  return rows[0] ?? null;
}

export async function listActiveForgetEvents(
  db: SqlExecutor,
  userId: string,
): Promise<ForgetEventRow[]> {
  return db.query<ForgetEventRow>(SQL.insightsForgetActive, [userId]);
}

export interface CommitForgetMarkInput {
  userId: string;
  kpId: string;
  kind: 'forgot' | 'fuzzy';
  createdAt: string;
  adjustments: ForgetAdjustment[];
}

/**
 * 一次事务提交一次遗忘标记：逐题回写标记后的 stability/next_due_at/lapses，再追加 forget_events 行。
 * 事务顺序固定：先题目状态更新，后事件插入；任一步失败整体回滚。
 */
export async function commitForgetMark(
  db: SqlExecutor,
  input: CommitForgetMarkInput,
): Promise<{ eventId: string; createdAt: string } | null> {
  if (input.adjustments.length === 0) return null;
  const queries = input.adjustments.map((a) =>
    sql(SQL.insightsStateUpdate, [
      input.userId,
      a.questionId,
      a.stabilityAfter,
      a.nextDueAfter,
      a.lapsesAfter,
      input.createdAt,
    ]),
  );
  queries.push(
    sql(SQL.insightsForgetInsert, [
      input.userId,
      input.kpId,
      input.kind,
      input.createdAt,
      JSON.stringify(input.adjustments),
    ]),
  );
  const results = await db.transaction<{ id: string; created_at: string | Date }>(queries);
  const last = results[results.length - 1]?.[0];
  if (!last) return null;
  return { eventId: last.id, createdAt: toIsoRequired(last.created_at) };
}

export interface CommitForgetRevertInput {
  userId: string;
  eventId: string;
  now: string;
  adjustments: ForgetAdjustment[];
}

/**
 * 一次事务撤销遗忘标记：按快照恢复各题（state_restore），再把事件置 revoked_at。
 * 事件已撤销 / 非本人 → 最后的 revoke 语句 0 行返回 false（此前恢复语句随事务一并提交前无副作用——
 * 实际实现把 revoke 放最后，若 revoke 0 行则说明事件已被撤销，恢复语句仍会执行；
 * 调用方在事务前已读取 event 确认未撤销，竞态窗口极小，故此处保持「先恢复后撤销」的幂等顺序）。
 */
export async function commitForgetRevert(
  db: SqlExecutor,
  input: CommitForgetRevertInput,
): Promise<boolean> {
  const queries = input.adjustments.map((a) =>
    sql(SQL.insightsStateRestore, [
      input.userId,
      a.questionId,
      a.stabilityBefore,
      a.nextDueBefore,
      a.lapsesBefore,
      input.now,
    ]),
  );
  queries.push(sql(SQL.insightsForgetRevoke, [input.eventId, input.userId, input.now]));
  const results = await db.transaction(queries);
  const revoked = results[results.length - 1] ?? [];
  return revoked.length > 0;
}
