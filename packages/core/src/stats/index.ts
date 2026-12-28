import type { Rating } from '@accounting/contracts';
import { NotImplementedError } from '../errors';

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

/** 03 §6：连续学习天数；若今日尚无作答则从昨日开始数（今日未学不清零）。 */
export function calcStreakDays(_dayKeysWithAnswer: string[], _today: string): number {
  throw new NotImplementedError('calcStreakDays');
}

/** 03 §6：ISO 周聚合（缺失日补 0），totals 求和。 */
export function summarizeWeek(_daily: StudyTimeDaily[], _dayKey: string): WeekSummary {
  throw new NotImplementedError('summarizeWeek');
}

/** 03 §6：每道题的错误率列表（errorRate = wrong / attempts，保留 3 位小数）。 */
export function errorRateByQuestion(
  _rows: Array<{ questionId: string; attempts: number; wrong: number }>,
): ErrorRateRow[] {
  throw new NotImplementedError('errorRateByQuestion');
}

/** 03 §6：按 KP 聚合错题；一题多 KP 时各计一次，按 errorRate desc 取前 10。 */
export function aggregateErrorByKp(
  _rows: QuestionStat[],
  _kpOf: (questionId: string) => string[],
): KpError[] {
  throw new NotImplementedError('aggregateErrorByKp');
}

/** 03 §6：近 N 天重复搜索（同一 normalized 次数 >= 2），按次数降序取前 10。 */
export function recentRepeatSearches(
  _logs: SearchLog[],
  _days = 7,
): Array<{ query: string; count: number }> {
  throw new NotImplementedError('recentRepeatSearches');
}

/** 03 §6：近 7 天评分>=3 的留存率（P2 可延后，接口先占位）。 */
export function examHoldRate7d(_logs: ReviewLog[]): number {
  throw new NotImplementedError('examHoldRate7d');
}
