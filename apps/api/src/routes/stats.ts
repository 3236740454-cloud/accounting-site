import { Hono } from 'hono';
import {
  addDays,
  calcStreakDays,
  isoWeekWindow,
  summarizeWeek,
  toDayKey,
  type StudyTimeDaily,
} from '@accounting/core';
import {
  SearchLogRequestSchema,
  type Mistake,
  type QuestionStat,
  type RecentSearch,
  type StatsToday,
  type StatsWeek,
} from '@accounting/contracts';
import {
  dayKeyOf,
  searchRepo,
  searchRowToResult,
  statsRepo,
  studyRepo,
  toIso,
  usersRepo,
} from '@accounting/db';
import { parseSettings } from '../auth';
import type { AppDeps } from '../deps';
import { unauthorized, validationError } from '../errors';
import { parseBody, parseLimit } from '../http';
import type { AppEnv } from '../types';

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function statsRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /** GET /api/stats/today：今日时长 / 作答 / 上限 / 连续天数（03 §6）。 */
  r.get('/stats/today', async (c) => {
    const userId = c.get('userId');
    const now = deps.clock();
    const dayKey = toDayKey(now);
    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');
    const settings = parseSettings(user.settings);

    const [daily, counts, answeredKeys] = await Promise.all([
      studyRepo.getDaily(deps.db, { userId, dayKey }),
      statsRepo.dayCounts(deps.db, { userId, dayKey }),
      statsRepo.answeredDayKeys(deps.db, userId),
    ]);
    const payload: StatsToday = {
      dayKey,
      activeMs: Number(daily?.active_ms ?? 0),
      questionMs: Number(daily?.question_ms ?? 0),
      answered: counts.answered,
      correct: counts.correct,
      cap: settings.dailyCap,
      streakDays: calcStreakDays(answeredKeys, dayKey),
    };
    return c.json(payload, 200);
  });

  /** GET /api/stats/week：ISO 周（周一为首日，Asia/Shanghai 日界）聚合，缺失日补 0。 */
  r.get('/stats/week', async (c) => {
    const userId = c.get('userId');
    const today = toDayKey(deps.clock());
    const { fromDayKey, toDayKey: toDayKeyOfWeek } = isoWeekWindow(today);

    const [dailyRows, reviewCounts] = await Promise.all([
      studyRepo.listDailyRange(deps.db, { userId, fromDayKey, toDayKey: toDayKeyOfWeek }),
      statsRepo.weekReviewCounts(deps.db, { userId, fromDayKey, toDayKey: toDayKeyOfWeek }),
    ]);
    const reviewsByDay = new Map(reviewCounts.map((row) => [row.day_key, row]));

    const input: StudyTimeDaily[] = dailyRows.map((row) => {
      const dk = dayKeyOf(row.day_key);
      const rev = reviewsByDay.get(dk);
      return {
        dayKey: dk,
        activeMs: Number(row.active_ms),
        questionMs: Number(row.question_ms),
        answered: rev ? rev.answered : Number(row.questions_answered ?? 0),
        correct: rev ? rev.correct : Number(row.questions_correct ?? 0),
      };
    });

    const summary = summarizeWeek(input, today);
    const payload: StatsWeek = {
      fromDayKey: summary.fromDayKey,
      toDayKey: summary.toDayKey,
      days: summary.days.map((d) => ({
        dayKey: d.dayKey,
        activeMs: d.activeMs,
        questionMs: d.questionMs,
        answered: d.answered,
        correct: d.correct,
      })),
      totals: {
        activeMs: summary.totals.activeMs,
        questionMs: summary.totals.questionMs,
        answered: summary.totals.answered,
        correct: summary.totals.correct,
      },
    };
    return c.json(payload, 200);
  });

  /** GET /api/stats/questions?limit=100：逐题作答统计（errorRate = wrong / attempts，3 位小数）。 */
  r.get('/stats/questions', async (c) => {
    const userId = c.get('userId');
    const limit = parseLimit(c, 100, 500);
    const rows = await statsRepo.questionAgg(deps.db, userId);
    const scored: QuestionStat[] = rows
      .filter((row) => row.attempts > 0)
      .map((row) => ({
        questionId: row.question_id,
        attempts: row.attempts,
        wrong: row.wrong,
        errorRate: round3(row.wrong / row.attempts),
        lastWrongAt: toIso(row.last_wrong_at),
      }));
    scored.sort((a, b) => {
      if (b.attempts !== a.attempts) return b.attempts - a.attempts;
      if (b.wrong !== a.wrong) return b.wrong - a.wrong;
      return a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0;
    });
    return c.json(scored.slice(0, limit), 200);
  });

  /** GET /api/mistakes?limit=30：错题排行（review_logs 中 rating=1 聚合）。 */
  r.get('/mistakes', async (c) => {
    const userId = c.get('userId');
    const limit = parseLimit(c, 30, 200);
    const rows = await statsRepo.topMistakes(deps.db, { userId, limit });
    const list: Mistake[] = rows.map((row) => ({
      questionId: row.question_id,
      wrongCount: Number(row.wrong_count),
      lastWrongAt: toIso(row.last_wrong_at),
    }));
    return c.json(list, 200);
  });

  /** GET /api/search/recent?limit=10：近 30 天 normalized 分组出现 ≥2 次的搜索词。 */
  r.get('/search/recent', async (c) => {
    const userId = c.get('userId');
    const limit = parseLimit(c, 10, 50);
    const toDay = toDayKey(deps.clock());
    const fromDay = addDays(toDay, -29);
    const rows = await searchRepo.recentSearches(deps.db, {
      userId,
      fromDayKey: fromDay,
      toDayKey: toDay,
      limit,
    });
    const list: RecentSearch[] = rows.map((row) => searchRowToResult(row));
    return c.json(list, 200);
  });

  /** POST /api/search/log：归一化（去首尾空白、折叠空白、小写）后写 search_logs。 */
  r.post('/search/log', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, SearchLogRequestSchema);
    const query = body.query.trim();
    const normalized = query.replace(/\s+/g, ' ').toLowerCase();
    if (normalized === '') {
      throw validationError({ issues: [{ path: 'query', message: 'query must not be blank' }] });
    }
    const now = deps.clock();
    await searchRepo.insertSearchLog(deps.db, {
      userId,
      query,
      normalized,
      dayKey: toDayKey(now),
      now: now.toISOString(),
    });
    return c.json({ ok: true as const }, 200);
  });

  return r;
}
