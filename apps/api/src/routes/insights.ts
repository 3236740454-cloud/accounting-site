import { Hono } from 'hono';
import {
  addDays,
  applyForgetMark,
  calcStreakDays,
  forgettingCurveSeries,
  kpRetrievability,
  kpStabilityFromQuestions,
  toDayKey,
} from '@accounting/core';
import {
  ForgetMarkRequestSchema,
  ForgettingQuerySchema,
  InsightsOverviewQuerySchema,
  type CardStateDTO,
  type ForgetMarkResponse,
  type ForgetRevertResponse,
  type ForgettingItem,
  type InsightsDaily,
  type InsightsDueForecast,
  type InsightsForgettingResponse,
  type InsightsOverviewResponse,
  type InsightsRecentKp,
  type SubjectId,
} from '@accounting/contracts';
import {
  cardStateFromRow,
  dayKeyOf,
  insightsRepo,
  parseJsonColumn,
  queueRepo,
  statsRepo,
  studyRepo,
  toIsoRequired,
  usersRepo,
  type ForgetAdjustment,
  type QuestionStateRow,
} from '@accounting/db';
import { resolveContentBaseUrl } from '../deps';
import type { AppDeps } from '../deps';
import { kpMetaOf, type ContentDirectory } from '../directory';
import { HttpError, notFound, unauthorized } from '../errors';
import { isUuid, parseBody, parseWith } from '../http';
import type { AppEnv } from '../types';

/** 最近学过的 KP 列表长度（08 §4.2）。 */
const RECENT_LIMIT = 12;

interface KpAggregate {
  kpId: string;
  /** 该 KP 已学题（state>0）的卡片状态。 */
  states: CardStateDTO[];
  /** 关联已学题里最大的 lastReviewAt。 */
  lastReviewAt: string | null;
  /** 关联已学题里最早的 nextDueAt（该 KP 下次到期）。 */
  nextDueAt: string | null;
  /** KP 缺目录元数据时的回退学科（来自关联题目）。 */
  fallbackSubject: SubjectId | undefined;
}

function laterIso(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function earlierIso(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

/**
 * 把已学（state>0）的 question_state 行按「题目 → kpIds」聚合到 KP 维度。
 * 同一题重复的 kpIds 去重；没有 kpIds 映射的题被忽略。
 */
function collectLearnedByKp(
  directory: ContentDirectory,
  learnedRows: QuestionStateRow[],
): Map<string, KpAggregate> {
  const map = new Map<string, KpAggregate>();
  for (const row of learnedRows) {
    const kpIds = directory.questionKps.get(row.question_id);
    if (!kpIds || kpIds.length === 0) continue;
    const state = cardStateFromRow(row);
    const subject = directory.questionSubjects.get(row.question_id);
    const seen = new Set<string>();
    for (const kpId of kpIds) {
      if (seen.has(kpId)) continue;
      seen.add(kpId);
      let agg = map.get(kpId);
      if (!agg) {
        agg = { kpId, states: [], lastReviewAt: null, nextDueAt: null, fallbackSubject: subject };
        map.set(kpId, agg);
      }
      agg.states.push(state);
      agg.lastReviewAt = laterIso(agg.lastReviewAt, state.lastReviewAt);
      agg.nextDueAt = earlierIso(agg.nextDueAt, state.nextDueAt);
      if (!agg.fallbackSubject && subject) agg.fallbackSubject = subject;
    }
  }
  return map;
}

function timeOrMin(iso: string | null | undefined): number {
  return iso === null || iso === undefined ? -Infinity : Date.parse(iso);
}

/** 按回顾时间倒序，并列按 kpId 升序（08 §4.2 recent / forgetting 的排序约定）。 */
function byLastReviewedDesc<T extends { kpId: string }>(
  a: T,
  b: T,
  timeOf: (item: T) => string | null | undefined,
): number {
  const ta = timeOrMin(timeOf(a));
  const tb = timeOrMin(timeOf(b));
  if (ta !== tb) return tb - ta;
  return a.kpId.localeCompare(b.kpId);
}

function parseAdjustments(raw: unknown): ForgetAdjustment[] {
  const arr = parseJsonColumn(raw);
  if (!Array.isArray(arr)) return [];
  const out: ForgetAdjustment[] = [];
  for (const item of arr) {
    if (typeof item !== 'object' || item === null) continue;
    const a = item as Record<string, unknown>;
    if (typeof a.questionId !== 'string') continue;
    out.push({
      questionId: a.questionId,
      stabilityBefore: Number(a.stabilityBefore ?? 0),
      stabilityAfter: Number(a.stabilityAfter ?? 0),
      nextDueBefore: typeof a.nextDueBefore === 'string' ? a.nextDueBefore : null,
      nextDueAfter: typeof a.nextDueAfter === 'string' ? a.nextDueAfter : null,
      lapsesBefore: Number(a.lapsesBefore ?? 0),
      lapsesAfter: Number(a.lapsesAfter ?? 0),
    });
  }
  return out;
}

export function insightsRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /** GET /api/insights/overview?days=30：复盘总览（08 §4.2）。 */
  r.get('/insights/overview', async (c) => {
    const userId = c.get('userId');
    const q = parseWith(InsightsOverviewQuerySchema, c.req.query());
    const now = deps.clock();
    const today = toDayKey(now);
    const days = q.days;
    const from = addDays(today, -(days - 1));

    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');

    const directory = await deps.directory(resolveContentBaseUrl(deps, c.env));
    const [weekCounts, range, answeredKeys, todayCounts, stateRows] = await Promise.all([
      statsRepo.weekReviewCounts(deps.db, { userId, fromDayKey: from, toDayKey: today }),
      studyRepo.listDailyRange(deps.db, { userId, fromDayKey: from, toDayKey: today }),
      statsRepo.answeredDayKeys(deps.db, userId),
      statsRepo.dayCounts(deps.db, { userId, dayKey: today }),
      queueRepo.listQuestionStates(deps.db, userId),
    ]);

    const weekByDay = new Map(weekCounts.map((row) => [dayKeyOf(row.day_key), row]));
    const studyByDay = new Map(range.map((row) => [dayKeyOf(row.day_key), Number(row.active_ms ?? 0)]));

    // daily：最近 days 天（含无数据日补零；从最早到今天）。
    const daily: InsightsDaily[] = [];
    for (let i = 0; i < days; i += 1) {
      const dayKey = addDays(from, i);
      const wc = weekByDay.get(dayKey);
      daily.push({
        dayKey,
        reviews: wc ? wc.answered : 0,
        correct: wc ? wc.correct : 0,
        studyMs: studyByDay.get(dayKey) ?? 0,
      });
    }

    const learnedRows = stateRows.filter((row) => row.state > 0);
    const learnedByKp = collectLearnedByKp(directory, learnedRows);

    // recent：最近学过的 KP 前 12（按 lastReviewedAt desc，并列按 kpId 升序）。
    const recentAll: InsightsRecentKp[] = [];
    for (const agg of learnedByKp.values()) {
      const meta = kpMetaOf(directory, agg.kpId, agg.fallbackSubject);
      if (!meta) continue;
      const stability = kpStabilityFromQuestions(agg.states);
      recentAll.push({
        kpId: agg.kpId,
        title: meta.title,
        subject: meta.subject,
        lastReviewedAt: agg.lastReviewAt,
        stability,
        retrievability: kpRetrievability(stability, agg.lastReviewAt, now),
      });
    }
    recentAll.sort((a, b) => byLastReviewedDesc(a, b, (x) => x.lastReviewedAt));
    const recent = recentAll.slice(0, RECENT_LIMIT);

    // dueForecast：未来 days 天每天 next_due_at 落在该北京日的题数（dayKey 升序）。
    const dueCountByDay = new Map<string, number>();
    for (const row of stateRows) {
      if (row.next_due_at === null || row.next_due_at === undefined) continue;
      const dueIso = toIsoRequired(row.next_due_at);
      const dueDay = toDayKey(new Date(dueIso));
      dueCountByDay.set(dueDay, (dueCountByDay.get(dueDay) ?? 0) + 1);
    }
    const dueForecast: InsightsDueForecast[] = [];
    for (let i = 0; i < days; i += 1) {
      const dayKey = addDays(today, i);
      dueForecast.push({ dayKey, count: dueCountByDay.get(dayKey) ?? 0 });
    }

    const payload: InsightsOverviewResponse = {
      dayKey: today,
      streakDays: calcStreakDays(answeredKeys, today),
      learnedKpCount: learnedByKp.size,
      reviewedToday: todayCounts.answered,
      daily,
      recent,
      dueForecast,
    };
    return c.json(payload, 200);
  });

  /** GET /api/insights/forgetting?days=30&limit=30：遗忘曲线列表（08 §4.2）。 */
  r.get('/insights/forgetting', async (c) => {
    const userId = c.get('userId');
    const q = parseWith(ForgettingQuerySchema, c.req.query());
    const now = deps.clock();
    const today = toDayKey(now);

    const directory = await deps.directory(resolveContentBaseUrl(deps, c.env));
    const [stateRows, forgetEvents] = await Promise.all([
      queueRepo.listQuestionStates(deps.db, userId),
      insightsRepo.listActiveForgetEvents(deps.db, userId),
    ]);

    const learnedRows = stateRows.filter((row) => row.state > 0);
    const learnedByKp = collectLearnedByKp(directory, learnedRows);

    // 每题在内容目录里关联的题目数（该 KP 的「关联题目」）。
    const questionCountByKp = new Map<string, number>();
    for (const kpIds of directory.questionKps.values()) {
      const unique = new Set(kpIds);
      for (const kpId of unique) {
        questionCountByKp.set(kpId, (questionCountByKp.get(kpId) ?? 0) + 1);
      }
    }

    // 未撤销的遗忘标记 → 按 KP 聚合（按时间升序）。
    const marksByKp = new Map<string, Array<{ kind: 'forgot' | 'fuzzy'; at: string; eventId: string }>>();
    for (const ev of forgetEvents) {
      if (ev.kind !== 'forgot' && ev.kind !== 'fuzzy') continue;
      const list = marksByKp.get(ev.kp_id) ?? [];
      list.push({ kind: ev.kind, at: toIsoRequired(ev.created_at), eventId: ev.id });
      marksByKp.set(ev.kp_id, list);
    }

    const items: ForgettingItem[] = [];
    for (const agg of learnedByKp.values()) {
      const meta = kpMetaOf(directory, agg.kpId, agg.fallbackSubject);
      if (!meta) continue;
      const stability = kpStabilityFromQuestions(agg.states);
      const lastReviewAt = agg.lastReviewAt;
      const marks = (marksByKp.get(agg.kpId) ?? [])
        .slice()
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.eventId.localeCompare(b.eventId));
      items.push({
        kpId: agg.kpId,
        title: meta.title,
        subject: meta.subject,
        stability,
        lastReviewAt,
        retrievability: kpRetrievability(stability, lastReviewAt, now),
        nextDueAt: agg.nextDueAt,
        questionCount: questionCountByKp.get(agg.kpId) ?? agg.states.length,
        learned: true,
        marks,
        series: forgettingCurveSeries(stability, lastReviewAt, now, q.days),
      });
    }
    items.sort((a, b) => byLastReviewedDesc(a, b, (x) => x.lastReviewAt));
    const payload: InsightsForgettingResponse = {
      dayKey: today,
      items: items.slice(0, q.limit),
    };
    return c.json(payload, 200);
  });

  /**
   * POST /api/insights/forget { kpId, kind }：手动遗忘标记（08 §4.2）。
   * 对该用户 question_state(state>0) 且 kpIds 含 kpId 的题逐个 applyForgetMark → 写回 + 记录 adjustments → 插 forget_events。
   */
  r.post('/insights/forget', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, ForgetMarkRequestSchema);
    const now = deps.clock();
    const nowIso = now.toISOString();

    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');

    const directory = await deps.directory(resolveContentBaseUrl(deps, c.env));
    const stateRows = await queueRepo.listQuestionStates(deps.db, userId);

    const adjustments: ForgetAdjustment[] = [];
    const afterStates: CardStateDTO[] = [];
    let nextDueAt: string | null = null;
    for (const row of stateRows) {
      if (row.state <= 0) continue;
      const kpIds = directory.questionKps.get(row.question_id);
      if (!kpIds || !kpIds.includes(body.kpId)) continue;
      const before = cardStateFromRow(row);
      const after = applyForgetMark(before, body.kind, now);
      adjustments.push({
        questionId: row.question_id,
        stabilityBefore: before.stability,
        stabilityAfter: after.stability,
        nextDueBefore: before.nextDueAt,
        nextDueAfter: after.nextDueAt,
        lapsesBefore: before.lapses,
        lapsesAfter: after.lapses,
      });
      afterStates.push(after);
      nextDueAt = earlierIso(nextDueAt, after.nextDueAt);
    }
    if (adjustments.length === 0) {
      throw new HttpError(422, 'NO_LEARNING', '还没有学过该知识点下的题目，先去刷几题再来标记');
    }

    const event = await insightsRepo.commitForgetMark(deps.db, {
      userId,
      kpId: body.kpId,
      kind: body.kind,
      createdAt: nowIso,
      adjustments,
    });
    if (!event) throw new Error('forget mark transaction returned no event row');

    const lastReviewAt = afterStates.reduce<string | null>(
      (acc, s) => laterIso(acc, s.lastReviewAt),
      null,
    );
    const stability = kpStabilityFromQuestions(afterStates);
    const payload: ForgetMarkResponse = {
      kpId: body.kpId,
      stability,
      retrievability: kpRetrievability(stability, lastReviewAt, now),
      nextDueAt,
      eventId: event.eventId,
      adjustedQuestions: adjustments.length,
    };
    return c.json(payload, 200);
  });

  /** DELETE /api/insights/forget/:eventId：撤销标记（恢复 adjustments，写 revoked_at；已撤销/非本人 → 404）。 */
  r.delete('/insights/forget/:eventId', async (c) => {
    const userId = c.get('userId');
    const eventId = c.req.param('eventId');
    if (!isUuid(eventId)) throw notFound('遗忘标记不存在');
    const now = deps.clock().toISOString();

    const event = await insightsRepo.getForgetEvent(deps.db, { id: eventId, userId });
    if (!event || event.revoked_at !== null && event.revoked_at !== undefined) {
      throw notFound('遗忘标记不存在');
    }
    const adjustments = parseAdjustments(event.adjustments);
    const revoked = await insightsRepo.commitForgetRevert(deps.db, {
      userId,
      eventId,
      now,
      adjustments,
    });
    if (!revoked) throw notFound('遗忘标记不存在');
    const payload: ForgetRevertResponse = { ok: true };
    return c.json(payload, 200);
  });

  return r;
}
