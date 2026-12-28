import { Hono } from 'hono';
import { DEFAULT_FSRS_CONFIG, schedule, toDayKey } from '@accounting/core';
import { ReviewRequestSchema, type CardStateDTO, type ReviewResponse } from '@accounting/contracts';
import { cardStateFromRow, queueRepo, reviewRepo, usersRepo } from '@accounting/db';
import type { ReviewLogRow } from '@accounting/db';
import { parseSettings } from '../auth';
import type { AppDeps } from '../deps';
import { conflict, notFound, unauthorized } from '../errors';
import { isUuid, parseBody } from '../http';
import type { AppEnv } from '../types';

/** review_logs.result 里保存的响应快照（首次提交时生成，重放时原样返回）。 */
interface ReviewSnapshot {
  ok: true;
  replayed: false;
  state: CardStateDTO;
  nextDueAt: string;
  today: { dayKey: string; answered: number; cap: number };
}

function parseSnapshot(raw: unknown): ReviewSnapshot | null {
  if (raw === null || raw === undefined) return null;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const state = v.state;
  const today = v.today;
  if (
    v.ok !== true ||
    typeof v.nextDueAt !== 'string' ||
    typeof state !== 'object' ||
    state === null ||
    typeof today !== 'object' ||
    today === null
  ) {
    return null;
  }
  return value as ReviewSnapshot;
}

function toResponse(snapshot: ReviewSnapshot, replayed: boolean): ReviewResponse {
  return {
    ok: true,
    replayed,
    state: snapshot.state,
    nextDueAt: snapshot.nextDueAt,
    today: snapshot.today,
  };
}

/** 幂等重放：同一 idempotencyKey 只能是同一用户的重放；跨用户冲突 → 409。 */
function replayFromLog(prior: ReviewLogRow, userId: string): ReviewResponse {
  if (prior.user_id !== userId) throw conflict('idempotencyKey conflict');
  const snapshot = parseSnapshot(prior.result);
  if (!snapshot) throw new Error('review_logs.result snapshot is corrupted');
  return toResponse(snapshot, true);
}

export function reviewRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /**
   * POST /api/review（02 §3.5 / §4 / I-04 / I-12 / I-15）。
   * 事务顺序：幂等检查 → review_logs → upsert question_state → queue_item done → upsert study_time_daily，
   * 整段由 reviewRepo.commitReview 的单条 CTE SQL（或 fake executor 的等价状态机）保证原子。
   */
  r.post('/review', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, ReviewRequestSchema);
    const now = deps.clock();
    const dayKey = toDayKey(now);
    const nowIso = now.toISOString();

    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');
    const settings = parseSettings(user.settings);

    const queueItemId = body.queueItemId ?? null;
    if (queueItemId !== null && !isUuid(queueItemId)) throw notFound('队列项不存在');

    const elapsedMs = Math.min(600_000, Math.max(300, body.elapsedMs));

    // 1) 幂等检查（先于一切写入）：同 key 重放返回同一份快照。
    const prior = await reviewRepo.findReviewByIdempotencyKey(deps.db, body.idempotencyKey);
    if (prior) return c.json(replayFromLog(prior, userId), 200);

    // 2) 读取当前状态并用 core 的 schedule 计算新状态（服务端时钟，Asia/Shanghai 日界由 core 处理）。
    const stateRow = await queueRepo.getQuestionState(deps.db, { userId, questionId: body.questionId });
    const stateBefore = stateRow ? cardStateFromRow(stateRow) : null;
    const stateAfter = schedule(stateBefore, body.rating, now, {
      ...DEFAULT_FSRS_CONFIG,
      requestRetention: settings.targetRetention,
    });
    if (stateAfter.nextDueAt === null) throw new Error('schedule() returned null nextDueAt');

    // 3) 原子提交（I-04）：幂等检查→review_logs→upsert question_state→queue_item done→upsert study_time_daily。
    const commit = await reviewRepo.commitReview(deps.db, {
      userId,
      questionId: body.questionId,
      queueItemId,
      rating: body.rating,
      correct: body.correct,
      elapsedMs,
      dayKey,
      reviewedAt: nowIso,
      idempotencyKey: body.idempotencyKey,
      stateBefore,
      stateAfter,
      nextDueAt: stateAfter.nextDueAt,
      cap: settings.dailyCap,
    });

    const hasLog = commit.log_id !== null && commit.log_id !== undefined;
    if (hasLog) {
      const snapshot = parseSnapshot(commit.result);
      if (!snapshot) throw new Error('review_logs.result snapshot is corrupted');
      return c.json(toResponse(snapshot, false), 200);
    }

    // 4) 未写入：可能是并发请求已用同一 idempotencyKey 落库（prior 未看见 → 撞唯一键被 ON CONFLICT 吞掉）。
    const priorSnapshot = parseSnapshot(commit.prior_result);
    if (priorSnapshot) {
      if (commit.prior_user_id !== null && commit.prior_user_id !== undefined && commit.prior_user_id !== userId) {
        throw conflict('idempotencyKey conflict');
      }
      return c.json(toResponse(priorSnapshot, true), 200);
    }
    const again = await reviewRepo.findReviewByIdempotencyKey(deps.db, body.idempotencyKey);
    if (again) return c.json(replayFromLog(again, userId), 200);

    // 5) 幂等键未冲突但 gate 拒绝：诊断具体原因并给出 409。
    if (queueItemId !== null) {
      const item = await queueRepo.findQueueItem(deps.db, { queueItemId, userId });
      if (!item) throw notFound('队列项不存在');
      if (item.question_id !== body.questionId) throw conflict('队列项与题目不匹配');
      if (item.status !== 'pending') throw conflict('队列项已处理');
    }
    const answeredToday = await reviewRepo.existsReviewToday(deps.db, {
      userId,
      questionId: body.questionId,
      dayKey,
    });
    if (answeredToday) throw conflict('该题今日已作答');
    throw conflict('提交被拒绝：队列项或当日作答状态已变化');
  });

  return r;
}
