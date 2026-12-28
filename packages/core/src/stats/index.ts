/**
 * 统计纯函数（03 §6）：无 I/O、无随机、无隐式时钟（基准时间一律从入参数据中取得）。
 */
import type { Rating } from '@accounting/contracts';
import { DAY_MS, addDays, compareDayKey, isoWeekWindow } from '../day';

export const EPSILON = 1e-9;

export interface StudyTimeDaily {
  dayKey: string;
  activeMs: number;
  questionMs: number;
  answered: number;
  correct: number;
}

export interface WeekSummary {
  fromDayKey: string;
  toDayKey: string;
  days: StudyTimeDaily[];
  totals: { activeMs: number; questionMs: number; answered: number; correct: number };
}

export interface QuestionStat {
  questionId: string;
  attempts: number;
  wrong: number;
  errorRate?: number;
  lastWrongAt?: string | null;
}

export interface ErrorRateRow {
  questionId: string;
  errorRate: number;
}

export interface KpError {
  kpId: string;
  kpAttempts: number;
  kpWrong: number;
  errorRate: number;
}

export interface SearchLog {
  query: string;
  normalized: string;
  dayKey: string;
}

export interface ReviewLog {
  questionId: string;
  rating: Rating;
  reviewedAt: string;
}

/** 保留 3 位小数（03 §7 的舍入口径）。 */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cmpStr(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** 浮点降序：|a-b| <= EPSILON 视为相等。 */
function descWithEps(a: number, b: number): number {
  if (Math.abs(a - b) <= EPSILON) return 0;
  return b - a;
}

/** 03 §6：连续学习天数；若今日尚无作答则从昨日开始数（今日未学不清零）。 */
export function calcStreakDays(dayKeysWithAnswer: string[], today: string): number {
  const answered = new Set<string>(dayKeysWithAnswer);
  let cursor = answered.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (answered.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** 03 §6：ISO 周聚合（缺失日补 0），totals 求和。 */
export function summarizeWeek(daily: StudyTimeDaily[], dayKey: string): WeekSummary {
  const { fromDayKey, toDayKey } = isoWeekWindow(dayKey);

  const byDay = new Map<string, StudyTimeDaily>();
  for (const entry of daily) {
    const existing = byDay.get(entry.dayKey);
    if (existing) {
      existing.activeMs += entry.activeMs;
      existing.questionMs += entry.questionMs;
      existing.answered += entry.answered;
      existing.correct += entry.correct;
    } else {
      byDay.set(entry.dayKey, {
        dayKey: entry.dayKey,
        activeMs: entry.activeMs,
        questionMs: entry.questionMs,
        answered: entry.answered,
        correct: entry.correct,
      });
    }
  }

  const days: StudyTimeDaily[] = [];
  const totals = { activeMs: 0, questionMs: 0, answered: 0, correct: 0 };
  let cursor = fromDayKey;
  for (let i = 0; i < 7; i += 1) {
    const entry = byDay.get(cursor) ?? {
      dayKey: cursor,
      activeMs: 0,
      questionMs: 0,
      answered: 0,
      correct: 0,
    };
    days.push(entry);
    totals.activeMs += entry.activeMs;
    totals.questionMs += entry.questionMs;
    totals.answered += entry.answered;
    totals.correct += entry.correct;
    cursor = addDays(cursor, 1);
  }

  return { fromDayKey, toDayKey, days, totals };
}

/**
 * 03 §6：每道题的错误率列表（errorRate = wrong / attempts，保留 3 位小数）。
 * attempts <= 0 的行跳过；排序：errorRate desc → questionId asc。
 */
export function errorRateByQuestion(
  rows: Array<{ questionId: string; attempts: number; wrong: number }>,
): ErrorRateRow[] {
  const scored: Array<{ questionId: string; rawRate: number }> = [];
  for (const row of rows) {
    if (row.attempts <= 0) continue;
    scored.push({ questionId: row.questionId, rawRate: row.wrong / row.attempts });
  }
  scored.sort((a, b) => {
    const byRate = descWithEps(a.rawRate, b.rawRate);
    if (byRate !== 0) return byRate;
    return cmpStr(a.questionId, b.questionId);
  });
  return scored.map((row) => ({ questionId: row.questionId, errorRate: round3(row.rawRate) }));
}

/**
 * 03 §6：按 KP 聚合错题；一题多 KP 时各计一次，按 errorRate desc 取前 10。
 * kpAttempts / kpWrong 为挂在该 KP 下的题目的 attempts / wrong 之和；
 * errorRate = kpWrong / kpAttempts（保留 3 位小数）；无作答的 KP 不出现。
 * 并列时：kpAttempts desc → kpId asc。
 */
export function aggregateErrorByKp(
  rows: QuestionStat[],
  kpOf: (questionId: string) => string[],
): KpError[] {
  const acc = new Map<string, { kpAttempts: number; kpWrong: number }>();
  for (const row of rows) {
    if (row.attempts <= 0) continue;
    const kpIds = new Set(kpOf(row.questionId));
    for (const kpId of kpIds) {
      const existing = acc.get(kpId) ?? { kpAttempts: 0, kpWrong: 0 };
      existing.kpAttempts += row.attempts;
      existing.kpWrong += row.wrong;
      acc.set(kpId, existing);
    }
  }

  const scored: Array<KpError & { rawRate: number }> = [];
  for (const [kpId, totals] of acc) {
    const rawRate = totals.kpAttempts > 0 ? totals.kpWrong / totals.kpAttempts : 0;
    scored.push({
      kpId,
      kpAttempts: totals.kpAttempts,
      kpWrong: totals.kpWrong,
      errorRate: round3(rawRate),
      rawRate,
    });
  }
  scored.sort((a, b) => {
    const byRate = descWithEps(a.rawRate, b.rawRate);
    if (byRate !== 0) return byRate;
    if (a.kpAttempts !== b.kpAttempts) return b.kpAttempts - a.kpAttempts;
    return cmpStr(a.kpId, b.kpId);
  });
  return scored.slice(0, 10).map(({ rawRate: _rawRate, ...rest }) => rest);
}

/**
 * 03 §6：近 N 天重复搜索（同一 normalized 次数 >= 2），按次数降序取前 10。
 * 无显式“今天”参数：以 logs 中的最大 dayKey 为基准日，窗口 = [基准日-(days-1), 基准日]（共 days 天）。
 * query 取该组在窗口内最近一次出现（同一 dayKey 取数组后者）的原始 query；
 * 并列时：最近出现日 desc → query asc。
 */
export function recentRepeatSearches(
  logs: SearchLog[],
  days = 7,
): Array<{ query: string; count: number }> {
  if (logs.length === 0 || days <= 0) return [];

  let maxDay = logs[0].dayKey;
  for (const log of logs) {
    if (compareDayKey(log.dayKey, maxDay) > 0) maxDay = log.dayKey;
  }
  const fromDay = addDays(maxDay, -(days - 1));

  interface Group {
    query: string;
    count: number;
    latestDay: string;
  }
  const groups = new Map<string, Group>();
  logs.forEach((log) => {
    if (compareDayKey(log.dayKey, fromDay) < 0) return;
    if (compareDayKey(log.dayKey, maxDay) > 0) return;
    const existing = groups.get(log.normalized);
    if (existing === undefined) {
      groups.set(log.normalized, { query: log.query, count: 1, latestDay: log.dayKey });
      return;
    }
    existing.count += 1;
    // 同 dayKey 时数组后面的覆盖 query（视为最近一次）。
    if (compareDayKey(log.dayKey, existing.latestDay) >= 0) {
      existing.latestDay = log.dayKey;
      existing.query = log.query;
    }
  });

  const repeated = [...groups.values()].filter((group) => group.count >= 2);
  repeated.sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    const byDay = compareDayKey(b.latestDay, a.latestDay);
    if (byDay !== 0) return byDay;
    return cmpStr(a.query, b.query);
  });
  return repeated.slice(0, 10).map((group) => ({ query: group.query, count: group.count }));
}

/**
 * 03 §6 / §5.1 护栏：近 7 天评分 >= 3 的留存率。
 * 无显式“今天”参数：以 logs 中最新 reviewedAt 为基准；窗口 = [基准 - 7d, 基准]；
 * 空日志返回 0。P2 可延后，此处给出确定性实现。
 */
export function examHoldRate7d(logs: ReviewLog[]): number {
  if (logs.length === 0) return 0;

  let maxMs = Date.parse(logs[0].reviewedAt);
  for (const log of logs) {
    const ms = Date.parse(log.reviewedAt);
    if (ms > maxMs) maxMs = ms;
  }
  const lowerMs = maxMs - 7 * DAY_MS;

  let total = 0;
  let held = 0;
  for (const log of logs) {
    const ms = Date.parse(log.reviewedAt);
    if (ms < lowerMs - EPSILON || ms > maxMs + EPSILON) continue;
    total += 1;
    if (log.rating + EPSILON >= 3) held += 1;
  }
  if (total === 0) return 0;
  return held / total;
}
