import type { SqlExecutor } from '../executor';
import { sql } from '../executor';
import { REVIEW_COMMIT_PARAMS, SQL } from '../sql';
import type { ReviewCommitRow, ReviewLogRow } from '../types';

export async function findReviewByIdempotencyKey(
  db: SqlExecutor,
  idempotencyKey: string,
): Promise<ReviewLogRow | null> {
  const rows = await db.query<ReviewLogRow>(SQL.reviewGetByIdem, [idempotencyKey]);
  return rows[0] ?? null;
}

export async function existsReviewToday(
  db: SqlExecutor,
  input: { userId: string; questionId: string; dayKey: string },
): Promise<boolean> {
  const rows = await db.query<{ found: number }>(SQL.reviewExistsToday, [
    input.userId,
    input.questionId,
    input.dayKey,
  ]);
  return rows.length > 0;
}

export interface CommitReviewInput {
  userId: string;
  questionId: string;
  queueItemId: string | null;
  rating: 1 | 2 | 3 | 4;
  correct: boolean;
  elapsedMs: number;
  dayKey: string;
  reviewedAt: string;
  idempotencyKey: string;
  stateBefore: unknown;
  stateAfter: unknown;
  nextDueAt: string;
  cap: number;
}

/**
 * review 提交的原子事务（02 §4 事务顺序）：
 *   幂等检查（prior）→ gate（队列项 pending + 今日未答）→ INSERT review_logs →
 *   upsert question_state → queue_item done → upsert study_time_daily。
 *
 * 全部写在一条带 CTE 的语句里、经 transaction() 一次性提交：并发两个请求时由
 * review_logs_idem_uq（idempotency_key 唯一）与「queue_item 仍为 pending」的 gate
 * 共同保证最多一条日志、最多一次 done；同日重复（I-15）由 gate 的「当日未答」子句拦截。
 * 并发同 key 的落败方可能拿到 gate_ok=1 但 log_id=null（ON CONFLICT DO NOTHING），
 * 由调用方按 idempotency_key 重读并重放（replayed:true）。
 */
export async function commitReview(db: SqlExecutor, input: CommitReviewInput): Promise<ReviewCommitRow> {
  const p: unknown[] = [];
  p[REVIEW_COMMIT_PARAMS.userId] = input.userId;
  p[REVIEW_COMMIT_PARAMS.questionId] = input.questionId;
  p[REVIEW_COMMIT_PARAMS.queueItemId] = input.queueItemId;
  p[REVIEW_COMMIT_PARAMS.rating] = input.rating;
  p[REVIEW_COMMIT_PARAMS.correct] = input.correct;
  p[REVIEW_COMMIT_PARAMS.elapsedMs] = input.elapsedMs;
  p[REVIEW_COMMIT_PARAMS.dayKey] = input.dayKey;
  p[REVIEW_COMMIT_PARAMS.reviewedAt] = input.reviewedAt;
  p[REVIEW_COMMIT_PARAMS.idempotencyKey] = input.idempotencyKey;
  p[REVIEW_COMMIT_PARAMS.stateBefore] = input.stateBefore === null ? null : JSON.stringify(input.stateBefore);
  p[REVIEW_COMMIT_PARAMS.stateAfter] = JSON.stringify(input.stateAfter);
  p[REVIEW_COMMIT_PARAMS.nextDueAt] = input.nextDueAt;
  p[REVIEW_COMMIT_PARAMS.cap] = input.cap;
  const results = await db.transaction<ReviewCommitRow>([sql(SQL.reviewCommit, p)]);
  return results[0][0];
}
